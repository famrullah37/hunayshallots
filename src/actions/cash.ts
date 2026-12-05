"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { STAFF_BACKDATE_DAYS, categoriesFor, isCashType } from "@/lib/cash";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { paymentKey, toSales } from "@/lib/sales";
import { PAYMENT_METHODS } from "@/lib/status";

export type CashRow = {
  key: string;
  date: Date;
  type: "in" | "out";
  category: string;
  description: string;
  amount: number;
  /** Hand-entered rows can be deleted; order rows follow the Lunas mark. */
  entryId?: string;
};

const CHANNEL_SHORT: Record<string, string> = {
  hunayshallots: "hunayshallots.com",
  bawanghunay: "bawanghunay.com",
  tiktok: "TikTok Shop",
  shopee: "Shopee",
  pos: "Penjualan langsung",
};
const methodLabel = (m?: string | null) => PAYMENT_METHODS.find((p) => p.value === m)?.label ?? m ?? "";

/**
 * Every cash movement before `end`: hand-entered entries plus one "in" row per order
 * marked Lunas, dated when it was marked. Cancelled orders are left out (refunded).
 * localOk = false when bawanghunay.com could not be reached, so its paid orders are missing.
 */
export async function getCashRows(end: Date): Promise<{ rows: CashRow[]; localOk: boolean }> {
  await requireAdmin();
  const [entries, payments] = await Promise.all([
    prisma.cashEntry.findMany({ where: { date: { lt: end } } }),
    prisma.orderPayment.findMany({ where: { paidAt: { lt: end } } }),
  ]);

  const refs = (channels: string[]) => payments.filter((p) => channels.includes(p.channel)).map((p) => p.orderRef);
  const localRefs = refs(["bawanghunay"]);
  const [exportOrders, manualOrders, products, localOrders] = await Promise.all([
    prisma.order.findMany({ where: { id: { in: refs(["hunayshallots"]) } } }),
    prisma.marketplaceOrder.findMany({ where: { id: { in: refs(["tiktok", "shopee", "pos"]) } } }),
    prisma.product.findMany({ select: { id: true, slug: true, nameId: true } }),
    localRefs.length ? fetchLocalOrders() : Promise.resolve([]),
  ]);

  const paidAt = new Map(payments.map((p) => [paymentKey(p.channel, p.orderRef), p.paidAt]));
  const sales = toSales(
    { exportOrders, localOrders: localOrders ?? [], manualOrders },
    products,
    new Set(paidAt.keys()),
  );

  const detail = new Map<string, { label: string; method?: string | null }>();
  for (const o of exportOrders) detail.set(paymentKey("hunayshallots", o.id), { label: o.customerName });
  for (const o of localOrders ?? [])
    detail.set(paymentKey("bawanghunay", o.id), { label: o.customer?.name ?? o.id, method: o.paymentMethod });
  for (const o of manualOrders)
    detail.set(paymentKey(o.channel, o.id), { label: o.customerName || o.externalId, method: o.paymentMethod });

  const orderRows: CashRow[] = sales
    .filter((s) => s.paid && s.status !== "batal" && s.value > 0)
    .map((s) => {
      const key = paymentKey(s.channel, s.orderRef);
      const d = detail.get(key);
      const method = methodLabel(d?.method);
      return {
        key,
        date: paidAt.get(key)!,
        type: "in" as const,
        category: "Penjualan",
        description: `${CHANNEL_SHORT[s.channel] ?? s.channel} · ${d?.label ?? s.orderRef}${method ? ` · ${method}` : ""}`,
        amount: s.value,
      };
    });

  const entryRows: CashRow[] = entries.map((e) => ({
    key: `entry:${e.id}`,
    date: e.date,
    type: e.type === "out" ? "out" : "in",
    category: e.category,
    description: [e.note, e.createdBy && `oleh ${e.createdBy}`].filter(Boolean).join(" · "),
    amount: e.amount,
    entryId: e.id,
  }));

  return {
    rows: [...orderRows, ...entryRows].sort((a, b) => a.date.getTime() - b.date.getTime()),
    localOk: localOrders !== null,
  };
}

/** Hand-entered entries dated in [start, end), for the financial report. */
export async function getCashEntriesBetween(start: Date, end: Date) {
  await requireAdmin();
  return prisma.cashEntry.findMany({ where: { date: { gte: start, lt: end } } });
}

/** Entries the signed-in employee recorded recently (no balances). */
export async function getMyCashEntries() {
  const user = await requirePermission("recordCash");
  return prisma.cashEntry.findMany({
    where: { createdBy: user.name },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 30,
  });
}

export async function addCashEntry(formData: FormData) {
  const user = await requirePermission("recordCash");
  const isAdmin = user.role === "admin";
  // "out:Bahan baku": one grouped select picks both the direction and the category.
  const [type = "", category = ""] = String(formData.get("kind") ?? "").split(/:(.*)/s);
  const date = String(formData.get("date") ?? "");
  const amount = Math.round(Number(formData.get("amount")));
  if (!isCashType(type) || !categoriesFor(isAdmin)[type].includes(category))
    throw new Error("Jenis atau kategori tidak valid");
  const today = toWibDate(new Date());
  if (!isDate(date) || date > today) throw new Error("Tanggal tidak valid");
  if (!isAdmin && date < addDays(today, -STAFF_BACKDATE_DAYS))
    throw new Error(`Tanggal paling lama ${STAFF_BACKDATE_DAYS} hari yang lalu`);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000_000) throw new Error("Jumlah tidak valid");

  await prisma.cashEntry.create({
    data: {
      type,
      category,
      amount,
      date: startOf(date),
      note: String(formData.get("note") ?? "").trim().slice(0, 300) || null,
      createdBy: user.name,
    },
  });
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
}

export async function deleteCashEntry(id: string) {
  await requireAdmin();
  await prisma.cashEntry.deleteMany({ where: { id } });
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
}
