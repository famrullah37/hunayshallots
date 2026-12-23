// Server helpers for Reseller DP / part payments (see src/lib/deposit.ts).

import { prisma } from "@/lib/prisma";
import { DEFAULT_DP_PERCENT, DP_PERCENT_KEY } from "@/lib/deposit";
import { paymentKey } from "@/lib/sales";

export async function getDpPercent(): Promise<number> {
  const row = await prisma.siteSettings.findUnique({ where: { key: DP_PERCENT_KEY } });
  const n = Number(row?.value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_DP_PERCENT;
}

/** "channel:orderRef" -> total part-paid so far (all dates). */
export async function installmentTotals(orderRefs?: string[]): Promise<Map<string, number>> {
  const rows = await prisma.orderInstallment.groupBy({
    by: ["channel", "orderRef"],
    where: orderRefs ? { orderRef: { in: orderRefs } } : undefined,
    _sum: { amount: true },
  });
  return new Map(rows.map((r) => [paymentKey(r.channel, r.orderRef), r._sum.amount ?? 0]));
}
