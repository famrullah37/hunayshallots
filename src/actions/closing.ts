"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getAccountDefaults } from "@/lib/accounts-server";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { formatIDR } from "@/lib/currency";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import type { MarketplaceItem } from "@/actions/marketplace";

const CASH_OVER = "Selisih kas lebih";
const CASH_SHORT = "Selisih kas kurang";

/** POS sales of one WIB day (not cancelled), split by payment method, with items sold. */
export async function getPosDaySummary(date: string) {
  await requirePermission("viewClosing");
  const orders = await prisma.marketplaceOrder.findMany({
    where: { channel: "pos", status: { not: "batal" }, createdAt: { gte: startOf(date), lt: startOf(addDays(date, 1)) } },
    orderBy: { createdAt: "asc" },
  });
  const by = (method: string) =>
    orders.filter((o) => (o.paymentMethod ?? "tunai") === method).reduce((s, o) => s + o.total, 0);
  const items = new Map<string, { name: string; quantity: number; value: number }>();
  for (const o of orders) {
    for (const i of o.items as MarketplaceItem[]) {
      const row = items.get(i.productId || i.name) ?? { name: i.name, quantity: 0, value: 0 };
      row.quantity += i.quantity;
      row.value += i.price * i.quantity;
      items.set(i.productId || i.name, row);
    }
  }
  // Per cashier, for the admin checking the till: who sold how much, in cash and in total.
  const cashiers = new Map<string, { name: string; transactions: number; cash: number; total: number; discount: number }>();
  for (const o of orders) {
    const name = o.handledBy ?? "-";
    const c = cashiers.get(name) ?? { name, transactions: 0, cash: 0, total: 0, discount: 0 };
    c.transactions += 1;
    c.total += o.total;
    c.discount += o.discount;
    if ((o.paymentMethod ?? "tunai") === "tunai") c.cash += o.total;
    cashiers.set(name, c);
  }
  // Every receipt of the day, cancelled ones included (shown struck through).
  const all = await prisma.marketplaceOrder.findMany({
    where: { channel: "pos", createdAt: { gte: startOf(date), lt: startOf(addDays(date, 1)) } },
    orderBy: { createdAt: "desc" },
  });
  return {
    sales: all.map((o) => ({
      id: o.id,
      time: o.createdAt,
      receiptNo: o.externalId,
      cashier: o.handledBy ?? "-",
      method: o.paymentMethod ?? "tunai",
      customer: o.customerName,
      items: (o.items as MarketplaceItem[]).map((i) => `${i.quantity}× ${i.name}`).join(", "),
      voucher: o.voucherCode ? { code: o.voucherCode, discount: o.discount } : null,
      total: o.total,
      cancelled: o.status === "batal",
    })),
    cashiers: [...cashiers.values()].sort((a, b) => b.total - a.total),
    transactions: orders.length,
    cash: by("tunai"),
    transfer: by("transfer"),
    qris: by("qris"),
    total: orders.reduce((s, o) => s + o.total, 0),
    items: [...items.values()].sort((a, b) => b.value - a.value),
  };
}

export async function getClosing(date: string) {
  await requirePermission("viewClosing");
  return prisma.cashClosing.findUnique({ where: { date: startOf(date) } });
}

export async function getRecentClosings(take = 30) {
  await requirePermission("viewClosing");
  return prisma.cashClosing.findMany({ orderBy: { date: "desc" }, take });
}

export type CloseState = { ok: boolean; message: string } | null;

const amountOf = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) ? Math.min(n, 2_000_000_000) : 0;
};

/** For useActionState. Staff close today only; the admin may close an earlier day. */
export async function closeCashDay(_prev: CloseState, formData: FormData): Promise<CloseState> {
  const user = await requirePermission("closeCash");
  const today = toWibDate(new Date());
  const date = String(formData.get("date") ?? today);
  if (!isDate(date) || date > today) return { ok: false, message: "Tanggal tidak valid." };
  if (user.role !== "admin" && date !== today) return { ok: false, message: "Hanya hari ini yang bisa ditutup. Hubungi admin." };
  if (String(formData.get("countedCash") ?? "").trim() === "")
    return { ok: false, message: "Isi jumlah uang yang dihitung di laci." };

  const existing = await prisma.cashClosing.findUnique({ where: { date: startOf(date) } });
  if (existing) return { ok: false, message: `Kasir tanggal ini sudah ditutup oleh ${existing.closedBy ?? "-"}.` };

  const summary = await getPosDaySummary(date);
  const openingCash = amountOf(formData.get("openingCash"));
  const drawerExpenses = amountOf(formData.get("drawerExpenses"));
  const countedCash = amountOf(formData.get("countedCash"));
  const expectedCash = openingCash + summary.cash - drawerExpenses;
  const difference = countedCash - expectedCash;
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;

  await prisma.$transaction(async (tx) => {
    // The cash book already counts each POS sale; only the difference is new money in or out.
    const entry =
      difference !== 0
        ? await tx.cashEntry.create({
            data: {
              type: difference > 0 ? "in" : "out",
              category: difference > 0 ? CASH_OVER : CASH_SHORT,
              amount: Math.abs(difference),
              date: startOf(date),
              note: `Tutup kasir ${date}${note ? ` · ${note}` : ""}`,
              createdBy: user.name,
              createdById: user.id,
              // The drawer difference belongs to the cash account.
              accountId: (await getAccountDefaults(tx)).tunai ?? null,
            },
          })
        : null;
    await tx.cashClosing.create({
      data: {
        date: startOf(date),
        openingCash,
        cashSales: summary.cash,
        transferSales: summary.transfer,
        qrisSales: summary.qris,
        transactions: summary.transactions,
        drawerExpenses,
        expectedCash,
        countedCash,
        difference,
        note,
        closedBy: user.name,
        closedById: user.id,
        cashEntryId: entry?.id ?? null,
      },
    });
  });
  revalidatePath("/admin/pos/tutup");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
  await logActivity("pos", "tutup kasir", `Tanggal ${date} · uang di laci ${formatIDR(countedCash)} · selisih ${formatIDR(difference)}`, null, user);
  return {
    ok: true,
    message:
      difference === 0
        ? "Kasir ditutup. Uang di laci cocok ✓"
        : `Kasir ditutup. Selisih ${difference > 0 ? "lebih" : "kurang"} ${formatIDR(Math.abs(difference))}, sudah dicatat di buku kas.`,
  };
}

/** Admin: undo a closing (and its cash difference entry) so the day can be closed again. */
export async function deleteClosing(id: string) {
  await requireAdmin();
  const closing = await prisma.cashClosing.findUnique({ where: { id } });
  if (!closing) return;
  await prisma.$transaction([
    ...(closing.cashEntryId ? [prisma.cashEntry.deleteMany({ where: { id: closing.cashEntryId } })] : []),
    prisma.cashClosing.delete({ where: { id } }),
  ]);
  await logActivity("pos", "batal tutup kasir", `Tanggal ${toWibDate(closing.date)} · selisih ${formatIDR(closing.difference)}`, id);
  revalidatePath("/admin/pos/tutup");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
}
