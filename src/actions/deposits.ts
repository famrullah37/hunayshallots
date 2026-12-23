"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { describeOrder } from "@/lib/order-ref";
import { formatIDR } from "@/lib/currency";
import { isDate, startOf, toWibDate } from "@/lib/period";
import { DP_PERCENT_KEY, isDepositChannel } from "@/lib/deposit";

type FormResult = { ok: boolean; message: string } | null;

function refresh() {
  for (const p of ["/admin/orders", "/admin/piutang", "/admin/cash", "/admin/neraca", "/admin/invoice", "/admin"]) revalidatePath(p);
}

/**
 * Record a DP / part payment of a Reseller order: amount, date, account. When the payments reach
 * the order total it is marked Lunas on that date. Finance and admin.
 */
export async function recordInstallment(orderId: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("markPaid");
  const amount = Math.round(Number(String(formData.get("amount") ?? "").replace(/[^\d]/g, "")));
  const date = String(formData.get("date") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, message: "Isi jumlah yang dibayar." };
  if (!isDate(date) || date > toWibDate(new Date())) return { ok: false, message: "Tanggal bayar tidak valid (tidak boleh setelah hari ini)." };
  const account = await prisma.account.findFirst({ where: { id: accountId, isActive: true }, select: { id: true, name: true } });
  if (!account) return { ok: false, message: "Pilih akun tempat uangnya masuk." };

  let result: { full: boolean; rest: number; externalId: string; channel: string };
  try {
    result = await prisma.$transaction(
      async (tx) => {
        const order = await tx.marketplaceOrder.findUnique({ where: { id: orderId } });
        if (!order || !isDepositChannel(order.channel)) throw new Error("Pesanan tidak ditemukan.");
        if (order.status === "batal") throw new Error("Pesanan ini dibatalkan.");
        const paid = await tx.orderPayment.findUnique({ where: { channel_orderRef: { channel: order.channel, orderRef: order.id } } });
        if (paid) throw new Error("Pesanan ini sudah Lunas.");
        const due = Math.max(order.total - order.platformFee, 0);
        const sofar = (await tx.orderInstallment.aggregate({ where: { channel: order.channel, orderRef: order.id }, _sum: { amount: true } }))._sum.amount ?? 0;
        const open = due - sofar;
        if (amount > open) throw new Error(`Melebihi sisa tagihan (${formatIDR(open)}).`);
        await tx.orderInstallment.create({
          data: { channel: order.channel, orderRef: order.id, amount, paidAt: startOf(date), accountId: account.id, paidBy: user.name, note },
        });
        const full = amount === open;
        // Paid in full: Lunas on this date. Its cash row holds 0 (all came in as part payments).
        if (full) await tx.orderPayment.create({ data: { channel: order.channel, orderRef: order.id, paidBy: user.name, paidAt: startOf(date), accountId: account.id } });
        return { full, rest: open - amount, externalId: order.externalId, channel: order.channel };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (e instanceof Error && !("code" in e)) return { ok: false, message: e.message };
    if ((e as { code?: string }).code === "P2034") return { ok: false, message: "Sedang dicatat orang lain. Muat ulang halaman, lalu ulangi." };
    throw e;
  }
  refresh();
  await logActivity(
    "pesanan",
    result.full ? "bayar pelunasan" : "bayar DP / sebagian",
    `${await describeOrder(result.channel, orderId)}: ${formatIDR(amount)} ke ${account.name} tgl ${date}${result.full ? " · Lunas" : ` · sisa ${formatIDR(result.rest)}`}`,
    orderId,
    user,
  );
  return { ok: true, message: result.full ? `Lunas: ${formatIDR(amount)} dicatat.` : `${formatIDR(amount)} dicatat. Sisa ${formatIDR(result.rest)}.` };
}

/** Remove a wrongly entered part payment (admin), only while the order is not Lunas. */
export async function deleteInstallment(id: string): Promise<string | void> {
  const user = await requireAdmin();
  const row = await prisma.orderInstallment.findUnique({ where: { id } });
  if (!row) return;
  const paid = await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel: row.channel, orderRef: row.orderRef } } });
  if (paid) return "Pesanan sudah Lunas. Batalkan tanda Lunas dulu, baru hapus pembayarannya.";
  await prisma.orderInstallment.delete({ where: { id } });
  refresh();
  await logActivity("pesanan", "hapus pembayaran sebagian", `${await describeOrder(row.channel, row.orderRef)}: ${formatIDR(row.amount)}`, row.orderRef, user);
}

/** Allow (or stop allowing) a Reseller order to ship before it is fully paid. Admin and finance. */
export async function setTempo(orderId: string, allow: boolean) {
  const user = await requirePermission("markPaid");
  const order = await prisma.marketplaceOrder.findUnique({ where: { id: orderId }, select: { channel: true } });
  if (!order || !isDepositChannel(order.channel)) return;
  await prisma.marketplaceOrder.update({ where: { id: orderId }, data: { allowTempo: allow || null, tempoBy: allow ? user.name : null } });
  refresh();
  await logActivity("pesanan", allow ? "izinkan tempo" : "cabut izin tempo", await describeOrder(order.channel, orderId), orderId, user);
}

/** Minimum DP in percent before a Reseller order may be Diproses (admin). */
export async function saveDpPercent(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const n = Math.round(Number(formData.get("percent")));
  if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, message: "Isi persentase 0–100." };
  await prisma.siteSettings.upsert({ where: { key: DP_PERCENT_KEY }, update: { value: String(n) }, create: { key: DP_PERCENT_KEY, value: String(n) } });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/orders");
  await logActivity("sistem", "ubah DP minimal", `${n}% untuk pesanan Reseller`, null, user);
  return { ok: true, message: `DP minimal ${n}% tersimpan.` };
}
