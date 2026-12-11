// Customers are built from orders: nothing is entered by hand. One customer = one phone number
// (0812…, +62 812… and 62812… are the same), so orders without a number are not listed.
// Server only (reads the database and bawanghunay.com).

import { prisma } from "@/lib/prisma";
import { fetchLocalOrders, localAddress } from "@/lib/bawanghunay";
import { orderNumber, paymentKey } from "@/lib/sales";
import { STOCK_OUT_STATUSES } from "@/lib/status";

export type CustomerGroup = "tiktok" | "instagram" | "online" | "offline";

export const GROUP_OF: Record<string, CustomerGroup> = {
  tiktok: "tiktok",
  shopee: "online",
  instagram: "instagram",
  hunayshallots: "online",
  bawanghunay: "online",
  pos: "offline",
  reseller: "offline",
};

export const CANCELLED = ["batal"];

export type CustomerOrder = {
  channel: string;
  orderRef: string;
  number: string;
  name: string;
  phone: string;
  address: string;
  items: { name: string; quantity: number; price: number }[];
  total: number;
  status: string;
  date: Date;
  /** null = not due yet (new or cancelled order, or a POS sale, which is paid at the till). */
  paid: boolean | null;
};

/** 0812…, +62 812…, 62812… all become 62812…, so one buyer is one row. */
export function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "").replace(/^0/, "62");
}

/**
 * Every order that has a phone number. `manualOnly` (kasir): only sales the team records,
 * not website orders. `localOk` is false when bawanghunay.com could not be reached.
 */
export async function getCustomerOrders(manualOnly: boolean): Promise<{ orders: CustomerOrder[]; localOk: boolean }> {
  const [exportOrders, localOrders, manualOrders, payments] = await Promise.all([
    manualOnly ? [] : prisma.order.findMany(),
    manualOnly ? [] : fetchLocalOrders(),
    prisma.marketplaceOrder.findMany({ where: { customerPhone: { not: null } } }),
    prisma.orderPayment.findMany({ select: { channel: true, orderRef: true } }),
  ]);
  const paidKeys = new Set(payments.map((p) => paymentKey(p.channel, p.orderRef)));
  const paid = (channel: string, ref: string, status: string) =>
    channel === "pos" || !STOCK_OUT_STATUSES.has(status) ? null : paidKeys.has(paymentKey(channel, ref));

  const orders: CustomerOrder[] = [
    ...exportOrders.map((o) => ({
      channel: "hunayshallots",
      orderRef: o.id,
      number: orderNumber(o),
      name: o.customerName,
      phone: o.whatsapp,
      address: [o.address, o.city, o.state, o.postalCode, o.country].filter(Boolean).join(", "),
      items: (o.items as { name?: string; quantity: number; price: number }[]).map((i) => ({
        name: i.name ?? "-",
        quantity: i.quantity,
        price: i.price,
      })),
      total: o.subtotal,
      status: o.status,
      date: o.createdAt,
      paid: paid("hunayshallots", o.id, o.status),
    })),
    ...(localOrders ?? []).map((o) => ({
      channel: "bawanghunay",
      orderRef: o.id,
      number: o.id,
      name: o.customer?.name ?? "",
      phone: o.customer?.phone ?? "",
      address: localAddress(o.customer),
      items: (o.items ?? []).map((i) => ({ name: i.productName, quantity: i.qty, price: i.price })),
      total: o.total ?? 0,
      status: o.status,
      date: new Date(o.createdAt),
      paid: paid("bawanghunay", o.id, o.status),
    })),
    ...manualOrders.map((o) => ({
      channel: o.channel,
      orderRef: o.id,
      number: o.externalId,
      name: o.customerName ?? "",
      phone: o.customerPhone ?? "",
      address: o.address ?? "",
      items: (o.items as { name?: string; quantity: number; price: number }[]).map((i) => ({
        name: i.name ?? "-",
        quantity: i.quantity,
        price: i.price,
      })),
      total: o.total,
      status: o.status,
      date: o.createdAt,
      paid: paid(o.channel, o.id, o.status),
    })),
  ].filter((o) => normalizePhone(o.phone).length >= 8);

  return { orders, localOk: localOrders !== null };
}

export type RepeatKind = "baru" | "ulang" | "setia";

export type CustomerSummary = {
  phone: string; // as typed in the latest order
  waDigits: string;
  name: string;
  groups: Set<CustomerGroup>;
  orders: number;
  /** Different days with an order: two receipts on one day are one visit, not a repeat. */
  visits: number;
  total: number;
  first: Date;
  last: Date;
  daysSinceLast: number;
  kind: RepeatKind;
  /** Bought again before, but nothing for LAPSED_DAYS or more: worth a WhatsApp. */
  lapsed: boolean;
};

/** Repeat buyers with no order for this many days are marked "lama tidak belanja". */
export const LAPSED_DAYS = 60;
/** From this many visits a buyer counts as loyal ("setia"). */
export const LOYAL_VISITS = 5;

const wibDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });

/** One row per phone number (cancelled orders left out), newest buyer first. */
export function summarizeCustomers(orders: CustomerOrder[], now = Date.now()): CustomerSummary[] {
  const byPhone = new Map<string, CustomerSummary & { days: Set<string> }>();
  for (const r of orders) {
    if (CANCELLED.includes(r.status)) continue;
    const key = normalizePhone(r.phone);
    const c = byPhone.get(key) ?? {
      phone: r.phone,
      waDigits: key,
      name: "",
      groups: new Set<CustomerGroup>(),
      orders: 0,
      visits: 0,
      total: 0,
      first: r.date,
      last: new Date(0),
      daysSinceLast: 0,
      kind: "baru" as RepeatKind,
      lapsed: false,
      days: new Set<string>(),
    };
    c.groups.add(GROUP_OF[r.channel] ?? "online");
    c.orders += 1;
    c.total += r.total;
    c.days.add(wibDay(r.date));
    if (r.date < c.first) c.first = r.date;
    if (r.date >= c.last) {
      c.last = r.date;
      c.phone = r.phone;
      if (r.name) c.name = r.name;
    } else if (!c.name && r.name) c.name = r.name;
    byPhone.set(key, c);
  }
  return [...byPhone.values()]
    .map(({ days, ...c }) => {
      const visits = days.size;
      const daysSinceLast = Math.floor((now - c.last.getTime()) / 86_400_000);
      const kind: RepeatKind = visits >= LOYAL_VISITS ? "setia" : visits >= 2 ? "ulang" : "baru";
      return { ...c, visits, daysSinceLast, kind, lapsed: visits >= 2 && daysSinceLast >= LAPSED_DAYS };
    })
    .sort((a, b) => b.last.getTime() - a.last.getTime());
}
