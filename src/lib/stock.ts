// Shared stock across channels. An order takes its items out of stock when its status
// enters STOCK_OUT_STATUSES and puts them back when it leaves (cancelled / back to new).
// StockDeduction remembers which orders are already deducted, so this is idempotent.
// Stock never goes below zero: an order whose items are not in stock cannot be processed
// (StockShortage is thrown inside the transaction, which then rolls back).

import { prisma } from "@/lib/prisma";
import { STOCK_OUT_STATUSES } from "@/lib/status";

export type StockChannel = "hunayshallots" | "bawanghunay" | "tiktok" | "shopee" | "instagram" | "reseller" | "pos";
export type StockItem = { productId: string; quantity: number };
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export const LOW_STOCK = 10;

import { StockShortage } from "@/lib/stock-error";
export { StockShortage, isStockShortage } from "@/lib/stock-error";

/**
 * Take product stock back out when undoing something that added it (purchase, stock opening,
 * opname, PO). Never below zero: if the goods were already sold, StockShortage.
 */
export async function takeBackProductStock(tx: Tx, productId: string, quantity: number) {
  if (quantity <= 0) {
    if (quantity < 0) await tx.product.updateMany({ where: { id: productId }, data: { stock: { increment: -quantity } } });
    return;
  }
  const { count } = await tx.product.updateMany({ where: { id: productId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
  if (!count) {
    const p = await tx.product.findUnique({ where: { id: productId }, select: { nameId: true, stock: true } });
    if (!p) return; // product deleted: nothing to take back
    throw new StockShortage(
      `Tidak bisa dibatalkan: ${p.nameId} sudah terjual (stok ${Math.max(p.stock, 0)} pcs, perlu dikurangi ${quantity}). Koreksi lewat Stock Opname.`,
    );
  }
}

/** Apply inside an existing transaction, so the order change and the stock change commit together. */
export async function applyStock(tx: Tx, channel: StockChannel, orderRef: string, items: StockItem[], status: string) {
  const out = STOCK_OUT_STATUSES.has(status);
  const existing = await tx.stockDeduction.findUnique({
    where: { channel_orderRef: { channel, orderRef } },
  });
  if (out && !existing) {
    const valid = items.filter((i) => i.productId && i.quantity > 0);
    // Same product on several lines: check the total.
    const need = new Map<string, number>();
    for (const i of valid) need.set(i.productId, (need.get(i.productId) ?? 0) + i.quantity);
    const products = await tx.product.findMany({ where: { id: { in: [...need.keys()] } }, select: { id: true, nameId: true, stock: true } });
    const short = products.filter((p) => p.stock < need.get(p.id)!);
    if (short.length)
      throw new StockShortage(
        `Stok tidak cukup: ${short.map((p) => `${p.nameId} (butuh ${need.get(p.id)}, stok ${Math.max(p.stock, 0)})`).join(", ")}.`,
      );
    await tx.stockDeduction.create({ data: { channel, orderRef, items: valid } });
    for (const [productId, quantity] of need) {
      // Conditional: a sale at the same moment cannot push it below zero either.
      const { count } = await tx.product.updateMany({ where: { id: productId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
      if (!count) throw new StockShortage("Stok baru saja berubah dan tidak cukup lagi. Coba lagi.");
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
