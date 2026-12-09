"use server";

import { describeOrder } from "@/lib/order-ref";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { paymentKey } from "@/lib/sales";
import { accountForPayment } from "@/lib/accounts-server";

const CHANNELS = ["hunayshallots", "bawanghunay", "tiktok", "shopee", "instagram", "reseller", "pos"];

/** Keys "channel:orderRef" of all paid orders, plus who marked them and when. */
export async function getPayments() {
  await requirePermission("viewOrders");
  const rows = await prisma.orderPayment.findMany();
  return new Map(rows.map((r) => [paymentKey(r.channel, r.orderRef), r]));
}

export async function setPaid(channel: string, orderRef: string, paid: boolean) {
  // Bookkeeping stays with admin; POS sales are marked paid when they are recorded.
  const user = await requirePermission("markPaid");
  if (!CHANNELS.includes(channel) || !orderRef || orderRef.length > 100) return;
  if (paid) {
    // POS / Instagram orders go to the account for how they were paid (tunai / transfer / QRIS).
    const method = ["tiktok", "shopee", "instagram", "reseller", "pos"].includes(channel)
      ? (await prisma.marketplaceOrder.findUnique({ where: { id: orderRef }, select: { paymentMethod: true } }))?.paymentMethod
      : null;
    const accountId = await accountForPayment(prisma, channel, method);
    await prisma.orderPayment.upsert({
      where: { channel_orderRef: { channel, orderRef } },
      create: { channel, orderRef, paidBy: user.name, accountId },
      update: {},
    });
  } else {
    await prisma.orderPayment.deleteMany({ where: { channel, orderRef } });
  }
  await logActivity("pesanan", paid ? "tandai lunas" : "batal lunas", await describeOrder(channel, orderRef), orderRef, user);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/piutang");
}
