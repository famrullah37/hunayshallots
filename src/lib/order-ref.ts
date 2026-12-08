// Readable description of an order for the activity log: "hunayshallots.com HS-261207-01
// (Budi, Malaysia)" instead of a database id.

import { prisma } from "@/lib/prisma";
import { orderNumber } from "@/lib/sales";
import { LOCAL_STATUSES, MARKETPLACE_STATUSES, STATUSES } from "@/lib/status";

const CHANNEL: Record<string, string> = {
  hunayshallots: "hunayshallots.com",
  bawanghunay: "bawanghunay.com",
  tiktok: "TikTok",
  shopee: "Shopee",
  instagram: "Instagram",
  reseller: "Reseller",
  pos: "POS",
};

export async function describeOrder(channel: string, orderRef: string): Promise<string> {
  const label = CHANNEL[channel] ?? channel;
  try {
    if (channel === "hunayshallots") {
      const o = await prisma.order.findUnique({ where: { id: orderRef }, select: { id: true, number: true, customerName: true, country: true } });
      if (o) return `${label} ${orderNumber(o)} (${[o.customerName, o.country].filter(Boolean).join(", ")})`;
    } else if (channel !== "bawanghunay") {
      const o = await prisma.marketplaceOrder.findUnique({ where: { id: orderRef }, select: { externalId: true, customerName: true } });
      if (o) return `${label} ${o.externalId}${o.customerName ? ` (${o.customerName})` : ""}`;
    }
  } catch {
    // fall through to the raw reference
  }
  // bawanghunay.com ids are already readable (ORD-…).
  return `${label} ${orderRef}`;
}

/** "processing" → "Diproses" for the log. */
export const statusText = (value: string) =>
  [...STATUSES, ...LOCAL_STATUSES, ...MARKETPLACE_STATUSES].find((s) => s.value === value)?.label ?? value;
