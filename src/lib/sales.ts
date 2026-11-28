// Normalises orders from every channel into one shape for the sales report and the
// "Belum lunas" filter. Values are item price × quantity in IDR, without shipping.

import type { StockChannel } from "@/lib/stock";
import { STOCK_OUT_STATUSES } from "@/lib/status";
import type { LocalOrder } from "@/lib/bawanghunay";

export const CHANNEL_LABELS: Record<StockChannel, string> = {
  hunayshallots: "hunayshallots.com",
  bawanghunay: "bawanghunay.com",
  tiktok: "TikTok Shop",
  shopee: "Shopee",
  pos: "Penjualan Langsung",
};

export type SaleItem = { productId: string; name: string; quantity: number; price: number };
export type Sale = {
  channel: StockChannel;
  orderRef: string;
  date: Date;
  status: string;
  items: SaleItem[];
  value: number;
  /** Processed or later and not cancelled: counts as sold. */
  sold: boolean;
  paid: boolean;
};

type ProductRef = { id: string; slug: string; nameId: string };
type ExportOrderLike = { id: string; createdAt: Date; status: string; items: unknown };
type ManualOrderLike = { id: string; channel: string; createdAt: Date; status: string; items: unknown };

export const paymentKey = (channel: string, orderRef: string) => `${channel}:${orderRef}`;

/** bawanghunay.com order items carry the product slug (older orders only the Indonesian name). */
export function resolveLocalProductId(
  products: ProductRef[],
  item: { slug?: string; productName: string },
): string {
  const product =
    products.find((p) => item.slug && p.slug === item.slug) ??
    products.find((p) => p.nameId.trim().toLowerCase() === item.productName.trim().toLowerCase());
  return product?.id ?? "";
}

export function toSales(
  {
    exportOrders,
    localOrders,
    manualOrders,
  }: { exportOrders: ExportOrderLike[]; localOrders: LocalOrder[]; manualOrders: ManualOrderLike[] },
  products: ProductRef[],
  paidKeys: Set<string>,
): Sale[] {
  const sale = (channel: StockChannel, orderRef: string, date: Date, status: string, items: SaleItem[]): Sale => ({
    channel,
    orderRef,
    date,
    status,
    items,
    value: items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    sold: STOCK_OUT_STATUSES.has(status),
    paid: paidKeys.has(paymentKey(channel, orderRef)),
  });

  return [
    ...exportOrders.map((o) =>
      sale(
        "hunayshallots",
        o.id,
        o.createdAt,
        o.status,
        (o.items as { id: string; name: string; quantity: number; price: number }[]).map((i) => ({
          productId: i.id,
          name: i.name,
          quantity: i.quantity,
          price: i.price,
        })),
      ),
    ),
    ...localOrders.map((o) =>
      sale(
        "bawanghunay",
        o.id,
        new Date(o.createdAt),
        o.status,
        (o.items ?? []).map((i) => ({
          productId: resolveLocalProductId(products, i),
          name: i.productName,
          quantity: i.qty,
          price: i.price,
        })),
      ),
    ),
    ...manualOrders.map((o) => sale(o.channel as StockChannel, o.id, o.createdAt, o.status, o.items as SaleItem[])),
  ];
}
