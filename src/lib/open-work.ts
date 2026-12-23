// Work already under way for a product: open production orders and stock requests waiting for
// production. Used to warn before a second PO / request for the same need is made.

import { prisma } from "@/lib/prisma";

const PO_STATUS: Record<string, string> = { baru: "Baru", dikerjakan: "Dikerjakan" };

/** Null when nothing is open for the product; else a sentence naming what is. */
export async function openWorkFor(productId: string, opts: { exceptRequestId?: string } = {}): Promise<string | null> {
  const [pos, requests] = await Promise.all([
    prisma.productionOrder.findMany({
      where: { productId, status: { in: ["baru", "dikerjakan"] } },
      select: { number: true, quantity: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.stockRequest.findMany({
      where: { productId, status: "diajukan", ...(opts.exceptRequestId ? { NOT: { id: opts.exceptRequestId } } : {}) },
      select: { number: true, quantity: true, requestedBy: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const parts = [
    ...pos.map((p) => `${p.number} (${p.quantity} pcs, ${PO_STATUS[p.status] ?? p.status})`),
    ...requests.map((r) => `permintaan ${r.number} (${r.quantity} pcs${r.requestedBy ? `, dari ${r.requestedBy}` : ""})`),
  ];
  return parts.length ? parts.join(", ") : null;
}
