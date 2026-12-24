"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { nextDocNumber } from "@/lib/doc-number";
import { requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { loadInvoiceSource, withItemCodes } from "@/lib/invoice-server";
import { paymentKey } from "@/lib/sales";
import { isDate, startOf } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;
const money = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) ? Math.min(n, 1_000_000_000) : 0;
};


/** Invoices, newest first, with whether the order is marked paid. */
export async function getInvoices() {
  await requirePermission("viewFinance");
  const [rows, payments] = await Promise.all([
    prisma.invoice.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
    prisma.orderPayment.findMany({ select: { channel: true, orderRef: true } }),
  ]);
  const paid = new Set(payments.map((p) => paymentKey(p.channel, p.orderRef)));
  return rows.map((r) => ({ ...r, paid: paid.has(paymentKey(r.channel, r.orderRef)) }));
}

/** By number (INV-261222-01, the readable address) or by the internal id (older links). */
export async function getInvoice(key: string) {
  await requirePermission("viewFinance");
  const k = String(key).trim().slice(0, 64); // the route param is already decoded
  const r = await prisma.invoice.findFirst({ where: { OR: [{ number: k }, { id: k }] }, orderBy: { createdAt: "desc" } });
  if (!r) return null;
  const p = await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel: r.channel, orderRef: r.orderRef } } });
  return { ...r, paid: Boolean(p), paidAt: p?.paidAt ?? null };
}

/**
 * Invoice for one order. Items and amounts come from the order on the server; the form only sets
 * the buyer's details, dates, shipping, terms and notes. One active invoice per order.
 */
export async function createInvoice(channel: string, orderRef: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("manageInvoices");
  const src = await loadInvoiceSource(channel, orderRef);
  if (!src) return { ok: false, message: "Pesanannya tidak ditemukan." };
  if (src.status === "batal") return { ok: false, message: "Pesanan ini dibatalkan." };
  const existing = await prisma.invoice.findFirst({ where: { channel, orderRef, status: "aktif" }, select: { number: true } });
  if (existing) return { ok: false, message: `Pesanan ini sudah punya invoice ${existing.number}. Batalkan dulu kalau ingin membuat ulang.` };

  const customerName = text(formData.get("customerName"), 120) ?? src.customerName;
  const issue = String(formData.get("issueDate") ?? "");
  const due = String(formData.get("dueDate") ?? "");
  if (!isDate(issue) || !isDate(due) || due < issue) return { ok: false, message: "Tanggal invoice / jatuh tempo tidak valid." };
  const shippingCost = money(formData.get("shippingCost"));
  const subtotal = src.items.reduce((t, i) => t + (i.listPrice ?? i.price) * i.quantity, 0);
  const net = src.items.reduce((t, i) => t + i.price * i.quantity, 0);
  const discount = subtotal - net;
  const total = net + shippingCost;
  if (total > 2_000_000_000) return { ok: false, message: "Total terlalu besar." };

  const items = await withItemCodes(src.items);
  const inv = await prisma.$transaction(async (tx) =>
    tx.invoice.create({
    data: {
      number: await nextDocNumber(tx, "INV", async (t, prefix) =>
        (await t.invoice.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } })).map((r) => r.number),
      ),
      channel,
      orderRef,
      orderNumber: src.orderNumber,
      customerName,
      company: text(formData.get("company"), 120),
      phone: text(formData.get("phone"), 30) ?? src.phone,
      address: text(formData.get("address"), 500) ?? src.address,
      items,
      subtotal,
      discount,
      shippingCost,
      total,
      issueDate: startOf(issue),
      dueDate: startOf(due),
      paymentTerms: text(formData.get("paymentTerms"), 300),
      notes: text(formData.get("notes"), 1000),
      createdBy: user.name,
    },
    }),
  );
  revalidatePath("/admin/invoice");
  await logActivity("pesanan", "buat invoice", `${inv.number} · ${src.channelLabel} ${src.orderNumber} · ${customerName} · ${formatIDR(total)}`, inv.id, user);
  redirect(`/admin/invoice/${inv.number}`);
}

/** Cancel an invoice (e.g. wrong details); the order can then get a new one. */
export async function cancelInvoice(id: string): Promise<string | void> {
  const user = await requirePermission("manageInvoices");
  const r = await prisma.invoice.findUnique({ where: { id } });
  if (!r) return;
  // A paid invoice is a record the buyer may hold: only the admin may cancel it.
  const paid = await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel: r.channel, orderRef: r.orderRef } } });
  if (paid && user.role !== "admin") return "Invoice ini sudah Lunas. Hanya Admin yang bisa membatalkannya.";
  await prisma.invoice.updateMany({ where: { id, status: "aktif" }, data: { status: "batal" } });
  revalidatePath("/admin/invoice");
  revalidatePath("/admin/invoice", "layout");
  await logActivity("pesanan", "batal invoice", `${r.number} · ${r.customerName} · ${formatIDR(r.total)}`, id, user);
}
