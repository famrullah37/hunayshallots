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
  instagram: "Instagram",
  reseller: "Reseller / B2B",
  pos: "Penjualan Langsung",
};

export type SaleItem = { productId: string; name: string; quantity: number; price: number };
export type Sale = {
  channel: StockChannel;
  orderRef: string;
  /** Order number people know: marketplace / POS receipt number, otherwise the order id. */
  number: string;
  date: Date;
  status: string;
  items: SaleItem[];
  value: number;
  /** What TikTok Shop / Shopee keep from this order (0 for other channels). */
  fee: number;
  /** Paid by the buyer on top of the items: shipping + transfer unique code (bawanghunay.com). */
  extra: number;
  /** Processed or later and not cancelled: counts as sold. */
  sold: boolean;
  paid: boolean;
};

type ProductRef = { id: string; slug: string; nameId: string };
type ExportOrderLike = { id: string; number?: string | null; createdAt: Date; status: string; items: unknown };

/** Readable number of a hunayshallots.com order; older orders get a short code from their id. */
export const orderNumber = (o: { id: string; number?: string | null }) => o.number || `HS-${o.id.slice(-6).toUpperCase()}`;
type ManualOrderLike = { id: string; channel: string; createdAt: Date; status: string; items: unknown; platformFee?: number; externalId?: string };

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
  const sale = (
    channel: StockChannel,
    orderRef: string,
    date: Date,
    status: string,
    items: SaleItem[],
    fee = 0,
    total?: number,
    number?: string,
  ): Sale => {
    const value = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return {
    channel,
    orderRef,
    number: number || orderRef,
    date,
    status,
    items,
    value,
    fee,
    extra: typeof total === "number" && total > value ? total - value : 0,
    sold: STOCK_OUT_STATUSES.has(status),
    paid: paidKeys.has(paymentKey(channel, orderRef)),
    };
  };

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
        0,
        undefined,
        orderNumber(o),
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
        0,
        o.total,
      ),
    ),
    ...manualOrders.map((o) =>
      sale(o.channel as StockChannel, o.id, o.createdAt, o.status, o.items as SaleItem[], o.platformFee ?? 0, undefined, o.externalId),
    ),
  ];
}

export type ProductSales = { productId: string; name: string; quantity: number; value: number; fee: number };

/**
 * Sales per product. Marketplace fees are per order: each order's fee is spread over its items
 * by value, so the per-product profit of TikTok/Shopee sales is not overstated.
 */
export function salesByProduct(sales: Sale[], nameById: Map<string, string>): ProductSales[] {
  const byProduct = new Map<string, ProductSales>();
  for (const s of sales) {
    for (const i of s.items) {
      const key = i.productId || `name:${i.name}`;
      const row = byProduct.get(key) ?? { productId: i.productId, name: nameById.get(i.productId) ?? i.name, quantity: 0, value: 0, fee: 0 };
      row.quantity += i.quantity;
      row.value += i.price * i.quantity;
      if (s.fee > 0 && s.value > 0) row.fee += (s.fee * i.price * i.quantity) / s.value;
      byProduct.set(key, row);
    }
  }
  return [...byProduct.values()].sort((a, b) => b.value - a.value);
}

/** Cash book categories that HPP already stands for: buying them is stock, not an expense. */
export const COST_OF_GOODS_CATEGORIES = ["Bahan baku", "Kemasan", "Barang dagangan"];

/**
 * HPP of sold items, using each product's current cost per piece. Items whose product has
 * no HPP yet are counted as 0 and listed in `missing` (product id or name → quantity).
 */
export function costOfSales(sales: Sale[], costs: Map<string, number>) {
  let total = 0;
  const missing = new Map<string, { productId: string; name: string; quantity: number }>();
  for (const s of sales) {
    for (const i of s.items) {
      const cost = costs.get(i.productId);
      if (cost !== undefined) {
        total += cost * i.quantity;
        continue;
      }
      const key = i.productId || `name:${i.name}`;
      const row = missing.get(key) ?? { productId: i.productId, name: i.name, quantity: 0 };
      row.quantity += i.quantity;
      missing.set(key, row);
    }
  }
  return { total, missing: [...missing.values()] };
}
