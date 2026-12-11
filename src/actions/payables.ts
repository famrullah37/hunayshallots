"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { entryText } from "@/lib/cash";
import { reportStart } from "@/lib/golive";
import { isDate, startOf, toWibDate } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;

export type PayableLine = {
  id: string;
  date: Date;
  dueDate: Date;
  text: string;
  amount: number;
  paid: number;
  remaining: number;
};
export type PayableVendor = {
  key: string;
  vendor: string;
  vendorId: string | null;
  lines: PayableLine[];
  remaining: number;
  nextDue: Date | null;
};

function refresh() {
  revalidatePath("/admin/hutang");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/neraca");
  revalidatePath("/admin");
}

/** Tempo purchases since go-live (or all, before it) with what is paid; open ones per vendor. */
async function loadPayables() {
  const from = await reportStart();
  const entries = await prisma.cashEntry.findMany({
    where: { dueDate: { not: null }, ...(from ? { date: { gte: from } } : {}) },
    orderBy: [{ dueDate: "asc" }, { date: "asc" }],
  });
  const payments = await prisma.vendorPayment.findMany({ where: { cashEntryId: { in: entries.map((e) => e.id) } } });
  const paidOf = new Map<string, number>();
  for (const p of payments) paidOf.set(p.cashEntryId, (paidOf.get(p.cashEntryId) ?? 0) + p.amount);
  return entries.map((e) => {
    const paid = paidOf.get(e.id) ?? 0;
    return { entry: e, paid, remaining: Math.max(e.amount - paid, 0) };
  });
}

/** What is still owed to vendors, grouped per vendor, earliest due first. */
export async function getPayables(): Promise<{ open: PayableVendor[]; total: number }> {
  await requirePermission("viewFinance");
  const rows = (await loadPayables()).filter((r) => r.remaining > 0);
  const groups = new Map<string, PayableVendor>();
  for (const { entry: e, paid, remaining } of rows) {
    const key = e.vendorId ?? `name:${(e.vendor ?? "").toLowerCase()}`;
    const g = groups.get(key) ?? { key, vendor: e.vendor ?? "(tanpa vendor)", vendorId: e.vendorId, lines: [], remaining: 0, nextDue: null };
    g.lines.push({ id: e.id, date: e.date, dueDate: e.dueDate!, text: entryText(e) || e.category, amount: e.amount, paid, remaining });
    g.remaining += remaining;
    if (!g.nextDue || e.dueDate! < g.nextDue) g.nextDue = e.dueDate;
    groups.set(key, g);
  }
  const open = [...groups.values()].sort((a, b) => (a.nextDue?.getTime() ?? 0) - (b.nextDue?.getTime() ?? 0));
  return { open, total: open.reduce((t, g) => t + g.remaining, 0) };
}

/** Total owed to vendors (for the balance sheet and the dashboard), plus how much is due soon. */
export async function getPayableTotals(dueWithinDays = 3): Promise<{ total: number; dueSoon: number; overdue: number }> {
  await requirePermission("viewFinance");
  const today = toWibDate(new Date());
  const soon = startOf(today).getTime() + dueWithinDays * 86_400_000;
  let total = 0;
  let dueSoon = 0;
  let overdue = 0;
  for (const r of await loadPayables()) {
    if (!r.remaining) continue;
    total += r.remaining;
    const due = r.entry.dueDate!.getTime();
    if (due < startOf(today).getTime()) overdue += r.remaining;
    else if (due <= soon) dueSoon += r.remaining;
  }
  return { total, dueSoon, overdue };
}

/** Recent payments to vendors (newest first), for the history and undo. */
export async function getVendorPayments(take = 30) {
  await requirePermission("viewFinance");
  return prisma.vendorPayment.findMany({ orderBy: [{ date: "desc" }, { createdAt: "desc" }], take });
}

/**
 * Pay a vendor: the amount goes to their open tempo purchases, earliest due first. One cash-out
 * row per purchase it settles. Never more than what is still owed.
 */
export async function payVendor(vendorKey: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("manageFinance");
  const amount = Number(String(formData.get("amount") ?? "").replace(/\D/g, ""));
  const date = String(formData.get("date") ?? "");
  const accountId = String(formData.get("accountId") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 2_000_000_000) return { ok: false, message: "Isi jumlah yang dibayar." };
  if (!isDate(date) || date > toWibDate(new Date())) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  const account = await prisma.account.findFirst({ where: { id: accountId, isActive: true }, select: { id: true, name: true } });
  if (!account) return { ok: false, message: "Pilih akun yang dipakai membayar." };

  let paidTo: { vendor: string; lines: number } | null = null;
  try {
    paidTo = await prisma.$transaction(async (tx) => {
      // Inside the transaction, so two payments at once cannot both settle the same debt.
      const from = await reportStart();
      const entries = await tx.cashEntry.findMany({
        where: { dueDate: { not: null }, ...(from ? { date: { gte: from } } : {}) },
        orderBy: [{ dueDate: "asc" }, { date: "asc" }, { createdAt: "asc" }],
      });
      const mine = entries.filter((e) => (e.vendorId ?? `name:${(e.vendor ?? "").toLowerCase()}`) === vendorKey);
      if (mine.length === 0) throw new Error("Hutang vendor ini tidak ditemukan.");
      const sums = await tx.vendorPayment.groupBy({ by: ["cashEntryId"], where: { cashEntryId: { in: mine.map((e) => e.id) } }, _sum: { amount: true } });
      const paid = new Map(sums.map((s) => [s.cashEntryId, s._sum.amount ?? 0]));
      const owed = mine.reduce((t, e) => t + Math.max(e.amount - (paid.get(e.id) ?? 0), 0), 0);
      if (amount > owed) throw new Error(`Lebih dari sisa hutang (${formatIDR(owed)}).`);
      let left = amount;
      let lines = 0;
      for (const e of mine) {
        if (left <= 0) break;
        const rest = Math.max(e.amount - (paid.get(e.id) ?? 0), 0);
        if (!rest) continue;
        const pay = Math.min(rest, left);
        if (startOf(date) < e.date) throw new Error(`Tanggal bayar sebelum tanggal pembelian (${toWibDate(e.date)}).`);
        await tx.vendorPayment.create({
          data: {
            cashEntryId: e.id,
            vendor: e.vendor,
            vendorId: e.vendorId,
            amount: pay,
            date: startOf(date),
            accountId: account.id,
            note: [entryText({ ...e, vendor: null, note: null }), note].filter(Boolean).join(" · ") || null,
            createdBy: user.name,
          },
        });
        left -= pay;
        lines++;
      }
      return { vendor: mine[0].vendor ?? "vendor", lines };
      // Serializable: two payments saved at the same moment (double click) cannot both pass the
      // "not more than what is owed" check; the second one fails and is asked to try again.
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (e) {
    if ((e as { code?: string }).code === "P2034")
      return { ok: false, message: "Ada pembayaran lain yang sedang disimpan untuk vendor ini. Muat ulang halaman, lalu coba lagi." };
    return { ok: false, message: e instanceof Error ? e.message : "Gagal menyimpan pembayaran." };
  }
  refresh();
  await logActivity("kas", "bayar hutang", `${paidTo.vendor} · ${formatIDR(amount)} dari ${account.name} · tanggal ${date}`, null, user);
  return { ok: true, message: `Pembayaran ${formatIDR(amount)} ke ${paidTo.vendor} tersimpan (${paidTo.lines} pembelian), kas ${account.name} berkurang.` };
}

/** Undo a payment: the debt is open again and the money is back in the account. */
export async function deleteVendorPayment(id: string): Promise<string | void> {
  const user = await requirePermission("manageFinance");
  const p = await prisma.vendorPayment.findUnique({ where: { id } });
  if (!p) return;
  await prisma.vendorPayment.delete({ where: { id } });
  refresh();
  await logActivity("kas", "batal bayar hutang", `${p.vendor ?? "-"} · ${formatIDR(p.amount)} · tanggal ${toWibDate(p.date)}`, id, user);
}
