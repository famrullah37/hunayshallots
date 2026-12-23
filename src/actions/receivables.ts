"use server";

import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { fetchLocalOrders, localAddress } from "@/lib/bawanghunay";
import { reportStart } from "@/lib/golive";
import { STOCK_OUT_STATUSES } from "@/lib/status";
import { CHANNEL_LABELS, orderNumber, paymentKey } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";
import { installmentTotals } from "@/lib/deposit-server";

export type ReceivableOrder = {
  channel: string;
  channelLabel: string;
  orderRef: string;
  number: string;
  date: Date;
  /** What the buyer still owes: items + shipping paid by the buyer − marketplace fee. */
  amount: number;
  /** Days since the order. */
  age: number;
};

export type ReceivableCustomer = {
  key: string;
  name: string;
  phone: string | null;
  address: string | null;
  orders: ReceivableOrder[];
  total: number;
  oldest: Date;
  /** Days since the oldest unpaid order. */
  age: number;
};

const DAY = 86_400_000;
const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").replace(/^62/, "0");

/**
 * Receivables: orders that are processed (stock taken) but not marked Lunas, from every channel,
 * grouped per buyer (by phone, else by name). Follows the go-live date like the reports.
 */
export async function getReceivables(): Promise<ReceivableCustomer[]> {
  await requirePermission("viewFinance");
  const from = await reportStart();
  const since = from ? { gte: from } : undefined;
  const statuses = [...STOCK_OUT_STATUSES];
  const [exportOrders, manualOrders, localOrders, payments] = await Promise.all([
    prisma.order.findMany({ where: { status: { in: statuses }, ...(since ? { createdAt: since } : {}) } }),
    prisma.marketplaceOrder.findMany({ where: { status: { in: statuses }, channel: { not: "pos" }, ...(since ? { createdAt: since } : {}) } }),
    fetchLocalOrders(),
    prisma.orderPayment.findMany({ select: { channel: true, orderRef: true } }),
  ]);
  const paid = new Set(payments.map((p) => paymentKey(p.channel, p.orderRef)));
  // DP / part payments already received are not owed any more.
  const partPaid = await installmentTotals(manualOrders.map((o) => o.id));
  const label = (c: string) => CHANNEL_LABELS[c as StockChannel] ?? c;

  type Raw = Omit<ReceivableOrder, "age"> & { name: string; phone: string | null; address: string | null };
  const raw: Raw[] = [];
  for (const o of exportOrders) {
    if (paid.has(paymentKey("hunayshallots", o.id))) continue;
    const items = o.items as { quantity: number; price: number }[];
    raw.push({
      channel: "hunayshallots",
      channelLabel: label("hunayshallots"),
      orderRef: o.id,
      number: orderNumber(o),
      date: o.createdAt,
      amount: items.reduce((t, i) => t + i.price * i.quantity, 0),
      name: o.customerName,
      phone: o.whatsapp,
      address: [o.address, o.city, o.country].filter(Boolean).join(", "),
    });
  }
  for (const o of manualOrders) {
    if (paid.has(paymentKey(o.channel, o.id))) continue;
    const open = Math.max(o.total - o.platformFee - (partPaid.get(paymentKey(o.channel, o.id)) ?? 0), 0);
    if (open <= 0) continue;
    raw.push({
      channel: o.channel,
      channelLabel: label(o.channel),
      orderRef: o.id,
      number: o.externalId,
      date: o.createdAt,
      amount: open,
      name: o.customerName || label(o.channel),
      phone: o.customerPhone,
      address: o.address,
    });
  }
  for (const o of localOrders ?? []) {
    const date = new Date(o.createdAt);
    if (!STOCK_OUT_STATUSES.has(o.status) || paid.has(paymentKey("bawanghunay", o.id)) || (from && date < from)) continue;
    raw.push({
      channel: "bawanghunay",
      channelLabel: label("bawanghunay"),
      orderRef: o.id,
      number: o.id,
      date,
      amount: o.total ?? (o.items ?? []).reduce((t, i) => t + i.price * i.qty, 0),
      name: o.customer?.name || "Pembeli bawanghunay.com",
      phone: o.customer?.phone ?? null,
      address: localAddress(o.customer) || null,
    });
  }

  // One buyer = same phone number, or the same name when there is no number.
  const groups = new Map<string, ReceivableCustomer>();
  const now = Date.now();
  for (const r of raw) {
    const key = digits(r.phone) || `name:${r.name.trim().toLowerCase()}`;
    const g = groups.get(key) ?? { key, name: r.name, phone: r.phone, address: r.address, orders: [], total: 0, oldest: r.date, age: 0 };
    g.orders.push({
      channel: r.channel,
      channelLabel: r.channelLabel,
      orderRef: r.orderRef,
      number: r.number,
      date: r.date,
      amount: r.amount,
      age: Math.floor((now - r.date.getTime()) / DAY),
    });
    g.total += r.amount;
    if (r.date < g.oldest) g.oldest = r.date;
    if (!g.address && r.address) g.address = r.address;
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, orders: g.orders.sort((a, b) => a.date.getTime() - b.date.getTime()), age: Math.floor((now - g.oldest.getTime()) / DAY) }))
    .sort((a, b) => b.age - a.age || b.total - a.total);
}
