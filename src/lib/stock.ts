// Shared stock across channels. An order takes its items out of stock when its status
// enters STOCK_OUT_STATUSES and puts them back when it leaves (cancelled / back to new).
// StockDeduction remembers which orders are already deducted, so this is idempotent.
// Stock may go negative: admins are expected to keep it up to date, the dashboard warns.

import { prisma } from "@/lib/prisma";
import { STOCK_OUT_STATUSES } from "@/lib/status";

export type StockChannel = "hunayshallots" | "bawanghunay" | "tiktok" | "shopee" | "instagram" | "pos";
export type StockItem = { productId: string; quantity: number };
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export const LOW_STOCK = 10;

/** Apply inside an existing transaction, so the order change and the stock change commit together. */
export async function applyStock(tx: Tx, channel: StockChannel, orderRef: string, items: StockItem[], status: string) {
  const out = STOCK_OUT_STATUSES.has(status);
  const existing = await tx.stockDeduction.findUnique({
    where: { channel_orderRef: { channel, orderRef } },
  });
  if (out && !existing) {
    const valid = items.filter((i) => i.productId && i.quantity > 0);
    await tx.stockDeduction.create({ data: { channel, orderRef, items: valid } });
    for (const i of valid) {
      await tx.product.updateMany({ where: { id: i.productId }, data: { stock: { decrement: i.quantity } } });
    }
  } else if (!out && existing) {
    await tx.stockDeduction.delete({ where: { id: existing.id } });
    for (const i of existing.items as StockItem[]) {
      await tx.product.updateMany({ where: { id: i.productId }, data: { stock: { increment: i.quantity } } });
    }
  }
}

export async function syncStock(channel: StockChannel, orderRef: string, items: StockItem[], status: string) {
  await prisma.$transaction((tx) => applyStock(tx, channel, orderRef, items, status));
}
