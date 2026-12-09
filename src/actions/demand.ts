"use server";

import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { resolveLocalProductId } from "@/lib/sales";

export type DemandRow = {
  productId: string;
  name: string;
  /** Pieces in orders that are not processed yet (Baru / Dikonfirmasi). */
  ordered: number;
  orders: number;
  stock: number;
  /** Pieces in open production orders (Baru / Dikerjakan). */
  inProduction: number;
  /** Still to plan: ordered − stock − in production (never below 0). */
  shortage: number;
  /** Trading goods (bought, not produced): the shortage is bought in Kas, not made with a PO. */
  bought: boolean;
};

/**
 * What the waiting orders need, per product: orders that are in the system but not processed
 * yet (stock is only taken when an order is processed). Lets everyone see what to produce.
 */
export async function getOrderDemand(): Promise<DemandRow[]> {
  await requirePermission("viewOrders");
  const [exportOrders, manualOrders, localOrders, deductions, products, openPos] = await Promise.all([
    prisma.order.findMany({ where: { status: "new" }, select: { items: true } }),
    prisma.marketplaceOrder.findMany({ where: { status: "baru", channel: { not: "pos" } }, select: { items: true } }),
    fetchLocalOrders(),
    prisma.stockDeduction.findMany({ where: { channel: "bawanghunay" }, select: { orderRef: true } }),
    prisma.product.findMany({ select: { id: true, slug: true, nameId: true, stock: true, category: true } }),
    prisma.productionOrder.findMany({ where: { status: { in: ["baru", "dikerjakan"] } }, select: { productId: true, quantity: true } }),
  ]);
  const deducted = new Set(deductions.map((d) => d.orderRef));

  const rows = new Map<string, { ordered: number; orders: number }>();
  const add = (lines: { productId: string; quantity: number }[]) => {
    const seen = new Set<string>();
    for (const l of lines) {
      if (!l.productId || l.quantity <= 0) continue;
      const r = rows.get(l.productId) ?? { ordered: 0, orders: 0 };
      r.ordered += l.quantity;
      if (!seen.has(l.productId)) r.orders += 1;
      seen.add(l.productId);
      rows.set(l.productId, r);
    }
  };
  for (const o of exportOrders) add((o.items as { id: string; quantity: number }[]).map((i) => ({ productId: i.id, quantity: i.quantity })));
  for (const o of manualOrders) add(o.items as { productId: string; quantity: number }[]);
  for (const o of localOrders ?? []) {
    if (!["baru", "dikonfirmasi"].includes(o.status) || deducted.has(o.id)) continue;
    add((o.items ?? []).map((i) => ({ productId: resolveLocalProductId(products, i), quantity: i.qty })));
  }

  const inProd = new Map<string, number>();
  for (const po of openPos) inProd.set(po.productId, (inProd.get(po.productId) ?? 0) + po.quantity);

  return [...rows.entries()]
    .flatMap(([productId, r]) => {
      const p = products.find((x) => x.id === productId);
      if (!p) return [];
      const inProduction = inProd.get(productId) ?? 0;
      const stock = Math.max(p.stock, 0);
      return [
        {
          productId,
          name: p.nameId,
          ordered: r.ordered,
          orders: r.orders,
          stock,
          inProduction,
          shortage: Math.max(r.ordered - stock - inProduction, 0),
          bought: p.category === "dagangan",
        },
      ];
    })
    .sort((a, b) => b.shortage - a.shortage || b.ordered - a.ordered);
}
