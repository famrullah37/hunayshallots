"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireTeam } from "@/actions/auth";
import { paymentKey } from "@/lib/sales";

const CHANNELS = ["hunayshallots", "bawanghunay", "tiktok", "shopee", "pos"];

/** Keys "channel:orderRef" of all paid orders, plus who marked them and when. */
export async function getPayments() {
  await requireTeam();
  const rows = await prisma.orderPayment.findMany();
  return new Map(rows.map((r) => [paymentKey(r.channel, r.orderRef), r]));
}

export async function setPaid(channel: string, orderRef: string, paid: boolean) {
  const user = await requireTeam();
  if (!CHANNELS.includes(channel) || !orderRef || orderRef.length > 100) return;
  if (paid) {
    await prisma.orderPayment.upsert({
      where: { channel_orderRef: { channel, orderRef } },
      create: { channel, orderRef, paidBy: user.name },
      update: {},
    });
  } else {
    await prisma.orderPayment.deleteMany({ where: { channel, orderRef } });
  }
  revalidatePath("/admin/orders");
  revalidatePath("/admin/reports");
}
