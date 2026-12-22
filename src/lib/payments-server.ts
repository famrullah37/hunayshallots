// Server-only payment helpers shared by the order actions.

import { describeOrder } from "@/lib/order-ref";
import { prisma } from "@/lib/prisma";
import { accountForPayment } from "@/lib/accounts-server";
import { logActivity } from "@/lib/activity";
import { isPayoutChannel } from "@/lib/payout";

/** Order statuses that mean "done": the order is then marked Lunas automatically. */
const DONE_STATUSES = new Set(["done", "selesai"]);

/**
 * Mark an order Lunas when it is set to Selesai (if it is not already). The money goes to the
 * account for its payment route, like marking it by hand.
 */
export async function markPaidWhenDone(
  channel: string,
  orderRef: string,
  status: string,
  method: string | null | undefined,
  user: { id: string | null; name: string; role: string },
) {
  if (!DONE_STATUSES.has(status)) return;
  // TikTok Shop / Shopee pay out days later: recorded in Keuangan -> Pencairan, not here.
  if (isPayoutChannel(channel)) return;
  const existing = await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel, orderRef } } });
  if (existing) return;
  const accountId = await accountForPayment(prisma, channel, method);
  await prisma.orderPayment.create({ data: { channel, orderRef, paidBy: user.name, accountId } });
  await logActivity("pesanan", "tandai lunas (otomatis)", `${await describeOrder(channel, orderRef)} · status Selesai`, orderRef, user);
}
