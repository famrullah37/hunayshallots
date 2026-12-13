// Paying a vendor's tempo purchases inside a caller's transaction: used by the Hutang page
// (cash payments) and by the director marking a transfer request as paid. Server only.

import type { prisma } from "@/lib/prisma";
import { formatIDR } from "@/lib/currency";
import { entryText } from "@/lib/cash";
import { reportStart } from "@/lib/golive";
import { startOf, toWibDate } from "@/lib/period";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Key of a vendor's debts: their id, or their name for purchases saved before the vendor list. */
export const debtKey = (e: { vendorId: string | null; vendor: string | null }) => e.vendorId ?? `name:${(e.vendor ?? "").toLowerCase()}`;

/**
 * Spread `amount` over the vendor's open tempo purchases, earliest due first: one VendorPayment
 * per purchase it settles. Throws (readable message) when there is nothing owed, the amount is
 * more than what is owed, or the date is before a purchase. Run it in a Serializable transaction.
 */
export async function allocateVendorPayment(
  tx: Tx,
  p: { vendorKey: string; amount: number; date: string; accountId: string; note: string | null; createdBy: string },
): Promise<{ vendor: string; lines: number }> {
  const from = await reportStart();
  const entries = await tx.cashEntry.findMany({
    where: { dueDate: { not: null }, ...(from ? { date: { gte: from } } : {}) },
    orderBy: [{ dueDate: "asc" }, { date: "asc" }, { createdAt: "asc" }],
  });
  const mine = entries.filter((e) => debtKey(e) === p.vendorKey);
  if (mine.length === 0) throw new Error("Hutang vendor ini tidak ditemukan.");
  const sums = await tx.vendorPayment.groupBy({ by: ["cashEntryId"], where: { cashEntryId: { in: mine.map((e) => e.id) } }, _sum: { amount: true } });
  const paid = new Map(sums.map((s) => [s.cashEntryId, s._sum.amount ?? 0]));
  const owed = mine.reduce((t, e) => t + Math.max(e.amount - (paid.get(e.id) ?? 0), 0), 0);
  if (p.amount > owed) throw new Error(`Lebih dari sisa hutang (${formatIDR(owed)}).`);
  let left = p.amount;
  let lines = 0;
  for (const e of mine) {
    if (left <= 0) break;
    const rest = Math.max(e.amount - (paid.get(e.id) ?? 0), 0);
    if (!rest) continue;
    const pay = Math.min(rest, left);
    if (startOf(p.date) < e.date) throw new Error(`Tanggal bayar sebelum tanggal pembelian (${toWibDate(e.date)}).`);
    await tx.vendorPayment.create({
      data: {
        cashEntryId: e.id,
        vendor: e.vendor,
        vendorId: e.vendorId,
        amount: pay,
        date: startOf(p.date),
        accountId: p.accountId,
        note: [entryText({ ...e, vendor: null, note: null }), p.note].filter(Boolean).join(" · ") || null,
        createdBy: p.createdBy,
      },
    });
    left -= pay;
    lines++;
  }
  return { vendor: mine[0].vendor ?? "vendor", lines };
}

/** How much is still owed to one vendor (for a transfer request). */
export async function owedToVendor(tx: Tx, vendorKey: string): Promise<{ vendor: string | null; vendorId: string | null; owed: number }> {
  const from = await reportStart();
  const entries = (
    await tx.cashEntry.findMany({ where: { dueDate: { not: null }, ...(from ? { date: { gte: from } } : {}) } })
  ).filter((e) => debtKey(e) === vendorKey);
  if (!entries.length) return { vendor: null, vendorId: null, owed: 0 };
  const sums = await tx.vendorPayment.groupBy({ by: ["cashEntryId"], where: { cashEntryId: { in: entries.map((e) => e.id) } }, _sum: { amount: true } });
  const paid = new Map(sums.map((s) => [s.cashEntryId, s._sum.amount ?? 0]));
  return {
    vendor: entries[0].vendor,
    vendorId: entries[0].vendorId,
    owed: entries.reduce((t, e) => t + Math.max(e.amount - (paid.get(e.id) ?? 0), 0), 0),
  };
}
