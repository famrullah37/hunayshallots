"use server";

import { clampStart, reportStart } from "@/lib/golive";
import { requirePermission } from "@/actions/auth";
import { getOrdersBetween } from "@/actions/order";
import { getMarketplaceOrdersBetween } from "@/actions/marketplace";
import { getProducts } from "@/actions/products";
import { getPayments } from "@/actions/payments";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { toSales } from "@/lib/sales";

/**
 * Sold orders (processed or later, not cancelled) from every channel created in [start, end).
 * localOk = false when bawanghunay.com could not be reached, so its orders are missing.
 */
export async function getSalesBetween(requestedStart: Date, end: Date) {
  await requirePermission("viewFinance");
  const start = clampStart(requestedStart, await reportStart());
  const [exportOrders, localOrders, manualOrders, products, payments] = await Promise.all([
    getOrdersBetween(start, end).catch(() => []),
    fetchLocalOrders(),
    getMarketplaceOrdersBetween(start, end).catch(() => []),
    getProducts().catch(() => []),
    getPayments().catch(() => new Map()),
  ]);
  const sales = toSales(
    { exportOrders, localOrders: localOrders ?? [], manualOrders },
    products,
    new Set(payments.keys()),
  ).filter((s) => s.sold && s.date >= start && s.date < end);
  return { sales, products, localOk: localOrders !== null };
}
