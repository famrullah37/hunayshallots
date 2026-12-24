// What an invoice is built from: the order as stored, read on the server (never what the browser
// sends). Works for every channel. Server only.

import { prisma } from "@/lib/prisma";
import { fetchLocalOrders, localAddress, type LocalOrder } from "@/lib/bawanghunay";
import { CHANNEL_LABELS, orderNumber } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";

export type InvoiceItem = { name: string; quantity: number; price: number; listPrice?: number; productId?: string; code?: string | null };

/** Kode barang of each item with a productId, as it is now (stored on the invoice when it is made). */
export async function withItemCodes(items: InvoiceItem[]): Promise<InvoiceItem[]> {
  const ids = [...new Set(items.map((i) => i.productId).filter((x): x is string => Boolean(x)))];
  if (!ids.length) return items;
  const codes = new Map((await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, code: true } })).map((p) => [p.id, p.code]));
  return items.map((i) => (i.productId && codes.get(i.productId) ? { ...i, code: codes.get(i.productId) } : i));
}

export type InvoiceSource = {
  channel: string;
  channelLabel: string;
  orderRef: string;
  orderNumber: string;
  date: Date;
  status: string;
  customerName: string;
  phone: string | null;
  address: string | null;
  items: InvoiceItem[];
  /** Paid on top of the items (shipping, unique transfer code); 0 when unknown. */
  shipping: number;
};

const label = (c: string) => CHANNEL_LABELS[c as StockChannel] ?? c;

/**
 * One order by channel + id, or null. `localOrders` = bawanghunay.com orders already fetched
 * (when loading many at once), so that site is asked once, not once per order.
 */
export async function loadInvoiceSource(
  channel: string,
  orderRef: string,
  localOrders?: LocalOrder[] | null,
): Promise<InvoiceSource | null> {
  if (channel === "hunayshallots") {
    const o = await prisma.order.findUnique({ where: { id: orderRef } });
    if (!o) return null;
    return {
      channel,
      channelLabel: label(channel),
      orderRef: o.id,
      orderNumber: orderNumber(o),
      date: o.createdAt,
      status: o.status,
      customerName: o.customerName,
      phone: o.whatsapp,
      address: [o.address, o.city, o.state, o.postalCode, o.country].filter(Boolean).join(", "),
      items: (o.items as { productId?: string; name?: string; quantity: number; price: number }[]).map((i) => ({
        name: i.name ?? "-",
        quantity: i.quantity,
        price: i.price,
        ...(typeof i.productId === "string" ? { productId: i.productId } : {}),
      })),
      shipping: 0,
    };
  }
  if (channel === "bawanghunay") {
    const o = (localOrders !== undefined ? localOrders : await fetchLocalOrders())?.find((x) => x.id === orderRef);
    if (!o) return null;
    const items = (o.items ?? []).map((i) => ({ name: i.productName, quantity: i.qty, price: i.price }));
    const value = items.reduce((t, i) => t + i.price * i.quantity, 0);
    return {
      channel,
      channelLabel: label(channel),
      orderRef: o.id,
      orderNumber: o.id,
      date: new Date(o.createdAt),
      status: o.status,
      customerName: o.customer?.name ?? "Pembeli bawanghunay.com",
      phone: o.customer?.phone ?? null,
      address: localAddress(o.customer) || null,
      items,
      shipping: Math.max((o.total ?? value) - value, 0),
    };
  }
  const o = await prisma.marketplaceOrder.findUnique({ where: { id: orderRef } });
  if (!o || o.channel !== channel) return null;
  const items = (o.items as { productId?: string; name?: string; quantity: number; price: number; listPrice?: number }[]).map((i) => ({
    ...(typeof i.productId === "string" ? { productId: i.productId } : {}),
    name: i.name ?? "-",
    quantity: i.quantity,
    price: i.price,
    ...(i.listPrice && i.listPrice !== i.price ? { listPrice: i.listPrice } : {}),
  }));
  const value = items.reduce((t, i) => t + i.price * i.quantity, 0);
  return {
    channel,
    channelLabel: label(channel),
    orderRef: o.id,
    orderNumber: o.externalId,
    date: o.createdAt,
    status: o.status,
    customerName: o.customerName || label(channel),
    phone: o.customerPhone,
    address: o.address,
    items,
    shipping: Math.max(o.total - value, 0),
  };
}

/** Recent orders (60 days, not cancelled) without an active invoice, for picking one. */
export async function recentInvoiceCandidates(): Promise<InvoiceSource[]> {
  const since = new Date(Date.now() - 60 * 86_400_000);
  const [exportOrders, manualOrders, localOrders, invoiced] = await Promise.all([
    prisma.order.findMany({ where: { createdAt: { gte: since } }, select: { id: true } }),
    prisma.marketplaceOrder.findMany({ where: { createdAt: { gte: since }, status: { not: "batal" } }, select: { id: true, channel: true } }),
    fetchLocalOrders(),
    prisma.invoice.findMany({ where: { status: "aktif" }, select: { channel: true, orderRef: true } }),
  ]);
  const done = new Set(invoiced.map((i) => `${i.channel}:${i.orderRef}`));
  const refs: { channel: string; ref: string }[] = [
    ...exportOrders.map((o) => ({ channel: "hunayshallots", ref: o.id })),
    ...manualOrders.map((o) => ({ channel: o.channel, ref: o.id })),
    ...(localOrders ?? []).filter((o) => o.status !== "batal" && new Date(o.createdAt) >= since).map((o) => ({ channel: "bawanghunay", ref: o.id })),
  ].filter((r) => !done.has(`${r.channel}:${r.ref}`));
  const loaded = await Promise.all(refs.slice(0, 150).map((r) => loadInvoiceSource(r.channel, r.ref, localOrders)));
  return loaded.filter((x): x is InvoiceSource => Boolean(x)).sort((a, b) => b.date.getTime() - a.date.getTime());
}
