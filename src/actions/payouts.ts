"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { describeOrder } from "@/lib/order-ref";
import { formatIDR } from "@/lib/currency";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { PAYOUT_CHANNELS, PAYOUT_MAX_DAYS, PAYOUT_MIN_DAYS, isPayoutChannel, payoutState } from "@/lib/payout";
import type { PayoutState } from "@/lib/payout";

type FormResult = { ok: boolean; message: string } | null;

const daysBetween = (from: string, to: string) => Math.round((startOf(to).getTime() - startOf(from).getTime()) / 86_400_000);

function refresh() {
  for (const p of ["/admin/pencairan", "/admin/orders", "/admin/piutang", "/admin/cash", "/admin/finance", "/admin/neraca", "/admin"]) revalidatePath(p);
}

export type PendingPayout = {
  id: string;
  channel: string;
  externalId: string;
  customerName: string | null;
  receivedOn: string; // WIB date the buyer received it (status Selesai)
  from: string; // expected payout window, WIB dates
  to: string;
  days: number;
  state: PayoutState;
  total: number;
  fee: number;
  expected: number; // total - platform fee
};

/**
 * TikTok Shop / Shopee orders received by the buyer whose payout is not recorded yet, oldest
 * first, plus the latest recorded payouts.
 */
export async function getPayouts() {
  await requirePermission("viewFinance");
  const today = toWibDate(new Date());
  const orders = await prisma.marketplaceOrder.findMany({
    where: { channel: { in: [...PAYOUT_CHANNELS] }, status: "selesai" },
    select: { id: true, channel: true, externalId: true, customerName: true, total: true, platformFee: true, completedAt: true, createdAt: true },
  });
  const payments = await prisma.orderPayment.findMany({
    where: { channel: { in: [...PAYOUT_CHANNELS] }, orderRef: { in: orders.map((o) => o.id) } },
  });
  const paid = new Map(payments.map((p) => [`${p.channel}:${p.orderRef}`, p]));
  const pending: PendingPayout[] = orders
    .filter((o) => !paid.has(`${o.channel}:${o.id}`))
    .map((o) => {
      // Orders finished before completedAt existed: their creation date is the best guess.
      const receivedOn = toWibDate(o.completedAt ?? o.createdAt);
      const days = daysBetween(receivedOn, today);
      return {
        id: o.id,
        channel: o.channel,
        externalId: o.externalId,
        customerName: o.customerName,
        receivedOn,
        from: addDays(receivedOn, PAYOUT_MIN_DAYS),
        to: addDays(receivedOn, PAYOUT_MAX_DAYS),
        days,
        state: payoutState(days),
        total: o.total,
        fee: o.platformFee,
        expected: Math.max(o.total - o.platformFee, 0),
      };
    })
    .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn));

  const recent = await prisma.orderPayment.findMany({
    where: { channel: { in: [...PAYOUT_CHANNELS] }, paidAt: { gte: startOf(addDays(today, -30)) } },
    orderBy: { paidAt: "desc" },
    take: 100,
  });
  const recentOrders = await prisma.marketplaceOrder.findMany({
    where: { id: { in: recent.map((r) => r.orderRef) } },
    select: { id: true, externalId: true, customerName: true, total: true, platformFee: true },
  });
  const accounts = await prisma.account.findMany({ select: { id: true, name: true } });
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const orderById = new Map(recentOrders.map((o) => [o.id, o]));
  const done = recent.flatMap((r) => {
    const o = orderById.get(r.orderRef);
    if (!o) return [];
    return [
      {
        channel: r.channel,
        orderRef: r.orderRef,
        externalId: o.externalId,
        customerName: o.customerName,
        paidOn: toWibDate(r.paidAt),
        amount: Math.max(o.total - o.platformFee, 0),
        adjust: r.feeAdjust ?? 0,
        account: r.accountId ? (accountName.get(r.accountId) ?? "-") : "-",
        by: r.paidBy,
      },
    ];
  });
  return { pending, done, today };
}

/** Payouts waiting longer than the usual 7 days: for the dashboard. */
export async function getLatePayoutCount(): Promise<{ count: number; amount: number }> {
  const { pending } = await getPayouts();
  const late = pending.filter((p) => p.state === "lewat");
  return { count: late.length, amount: late.reduce((s, p) => s + p.expected, 0) };
}

/**
 * Record payouts: the ticked orders, the date the money reached the seller balance, the
 * account (seller balance, bank or e-wallet) and per order the amount actually paid out.
 * A different amount moves the order's platform fee, so sales, profit and cash all show what
 * really came in.
 */
export async function recordPayouts(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("markPaid");
  const ids = [...new Set(formData.getAll("orderId").map(String).filter(Boolean))].slice(0, 200);
  const date = String(formData.get("date") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  const today = toWibDate(new Date());
  if (ids.length === 0) return { ok: false, message: "Centang pesanan yang sudah cair." };
  if (!isDate(date) || date > today) return { ok: false, message: "Tanggal cair tidak valid (tidak boleh setelah hari ini)." };
  const account = await prisma.account.findFirst({ where: { id: accountId, isActive: true }, select: { id: true, name: true, type: true } });
  if (!account) return { ok: false, message: "Pilih akun tempat dana cair (mis. Saldo TikTok Shop)." };
  if (account.type === "tunai") return { ok: false, message: "Dana marketplace tidak cair ke kas tunai. Pilih akun saldo penjual, bank atau e-wallet." };

  const amounts = new Map<string, number>();
  for (const id of ids) {
    const raw = String(formData.get(`amount_${id}`) ?? "").replace(/[^\d]/g, "");
    const n = Number(raw);
    if (!raw || !Number.isInteger(n) || n < 0) return { ok: false, message: "Isi jumlah yang cair untuk setiap pesanan yang dicentang." };
    amounts.set(id, n);
  }

  let lines: string[];
  try {
    lines = await prisma.$transaction(
      async (tx) => {
        const orders = await tx.marketplaceOrder.findMany({ where: { id: { in: ids } } });
        if (orders.length !== ids.length) throw new Error("Ada pesanan yang tidak ditemukan. Muat ulang halaman.");
        const out: string[] = [];
        for (const o of orders) {
          if (!isPayoutChannel(o.channel) || o.status !== "selesai") throw new Error(`Pesanan ${o.externalId} belum Selesai (belum diterima pembeli).`);
          const received = toWibDate(o.completedAt ?? o.createdAt);
          if (date < received) throw new Error(`Tanggal cair ${o.externalId} sebelum barang diterima (${received}).`);
          const amount = amounts.get(o.id)!;
          if (amount > o.total) throw new Error(`Jumlah cair ${o.externalId} (${formatIDR(amount)}) melebihi total pesanan (${formatIDR(o.total)}).`);
          const exists = await tx.orderPayment.findUnique({ where: { channel_orderRef: { channel: o.channel, orderRef: o.id } } });
          if (exists) throw new Error(`Pencairan ${o.externalId} sudah dicatat.`);
          const newFee = o.total - amount;
          const adjust = newFee - o.platformFee;
          if (adjust !== 0) await tx.marketplaceOrder.update({ where: { id: o.id }, data: { platformFee: newFee } });
          await tx.orderPayment.create({
            data: { channel: o.channel, orderRef: o.id, paidBy: user.name, paidAt: startOf(date), accountId: account.id, feeAdjust: adjust || null },
          });
          out.push(`${o.externalId} ${formatIDR(amount)}${adjust ? ` (selisih ${adjust > 0 ? "−" : "+"}${formatIDR(Math.abs(adjust))} dari perkiraan)` : ""}`);
        }
        return out;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (e instanceof Error && !("code" in e)) return { ok: false, message: e.message };
    if ((e as { code?: string }).code === "P2034" || (e as { code?: string }).code === "P2002")
      return { ok: false, message: "Pencairan sedang dicatat orang lain. Muat ulang halaman, lalu ulangi." };
    throw e;
  }
  refresh();
  await logActivity("pesanan", "catat pencairan", `${lines.length} pesanan ke ${account.name} tgl ${date}: ${lines.join(", ")}`.slice(0, 1000), null, user);
  const total = [...amounts.values()].reduce((s, n) => s + n, 0);
  return { ok: true, message: `${lines.length} pencairan dicatat ke ${account.name}: ${formatIDR(total)}.` };
}

/** Undo a recorded payout (admin): the order waits again and its platform fee goes back. */
export async function undoPayout(channel: string, orderRef: string): Promise<string | void> {
  const user = await requireAdmin();
  if (!isPayoutChannel(channel)) return;
  const done = await prisma.$transaction(async (tx) => {
    const payment = await tx.orderPayment.findUnique({ where: { channel_orderRef: { channel, orderRef } } });
    if (!payment) return false;
    if (payment.feeAdjust) await tx.marketplaceOrder.updateMany({ where: { id: orderRef }, data: { platformFee: { decrement: payment.feeAdjust } } });
    await tx.orderPayment.delete({ where: { id: payment.id } });
    return true;
  });
  if (!done) return;
  refresh();
  await logActivity("pesanan", "batal pencairan", await describeOrder(channel, orderRef), orderRef, user);
}
