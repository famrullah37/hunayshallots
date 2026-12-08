"use server";

import { describeOrder } from "@/lib/order-ref";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { paymentKey } from "@/lib/sales";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { updateLocalOrderStatus, updateOrderStatus } from "@/actions/order";
import { updateMarketplaceOrderStatus } from "@/actions/marketplace";

export type FormResult = { ok: boolean; message: string } | null;

const CHANNELS = ["hunayshallots", "bawanghunay", "tiktok", "shopee", "instagram", "reseller"];
// Statuses before "sent" per channel: saving a tracking number moves the order on to sent.
const BEFORE_SENT: Record<string, string[]> = {
  hunayshallots: ["new"],
  bawanghunay: ["baru", "dikonfirmasi"],
  marketplace: ["baru", "diproses"],
};

/** Tracking numbers keyed "channel:orderRef". */
export async function getShipments() {
  await requirePermission("viewOrders");
  const rows = await prisma.shipment.findMany();
  return new Map(rows.map((r) => [paymentKey(r.channel, r.orderRef), r]));
}

/**
 * Save the courier and tracking number of a shipped order and move it to Dikirim (website
 * orders of hunayshallots.com, which have no Dikirim status, go to Diproses). Stock follows the
 * status change as usual.
 */
export async function saveShipment(channel: string, orderRef: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("changeOrderStatus");
  if (!CHANNELS.includes(channel) || !orderRef || orderRef.length > 100) return { ok: false, message: "Pesanan tidak dikenal." };
  const courier = String(formData.get("courier") ?? "").trim().slice(0, 40);
  const trackingNo = String(formData.get("trackingNo") ?? "").trim().replace(/\s+/g, "").slice(0, 60);
  if (!courier) return { ok: false, message: "Pilih / isi kurirnya." };
  if (!trackingNo) return { ok: false, message: "Isi nomor resinya." };

  await prisma.shipment.upsert({
    where: { channel_orderRef: { channel, orderRef } },
    create: { channel, orderRef, courier, trackingNo, shippedBy: user.name },
    update: { courier, trackingNo, shippedBy: user.name, shippedAt: new Date() },
  });

  // Move the order on to sent when it is still before that. A failure (e.g. bawanghunay.com
  // unreachable) keeps the tracking number and says so.
  let statusNote = "";
  try {
    if (channel === "hunayshallots") {
      const o = await prisma.order.findUnique({ where: { id: orderRef }, select: { status: true } });
      if (o && BEFORE_SENT.hunayshallots.includes(o.status)) statusNote = (await updateOrderStatus(orderRef, "processing")) ?? "";
    } else if (channel === "bawanghunay") {
      const o = (await fetchLocalOrders())?.find((x) => x.id === orderRef);
      if (o && BEFORE_SENT.bawanghunay.includes(o.status)) statusNote = (await updateLocalOrderStatus(orderRef, "dikirim")) ?? "";
    } else {
      const o = await prisma.marketplaceOrder.findUnique({ where: { id: orderRef }, select: { status: true } });
      if (o && BEFORE_SENT.marketplace.includes(o.status)) statusNote = (await updateMarketplaceOrderStatus(orderRef, "dikirim")) ?? "";
    }
  } catch {
    statusNote = " Status pesanan belum berubah, ubah manual ke Dikirim.";
  }

  revalidatePath("/admin/orders");
  await logActivity("pesanan", "input resi", `${await describeOrder(channel, orderRef)}: ${courier} ${trackingNo}`, orderRef, user);
  if (statusNote && !statusNote.startsWith(" ")) statusNote = ` Status belum berubah: ${statusNote}`;
  return { ok: true, message: `Resi ${courier} ${trackingNo} tersimpan.${statusNote}` };
}

export async function deleteShipment(channel: string, orderRef: string) {
  const user = await requirePermission("changeOrderStatus");
  const gone = await prisma.shipment.findUnique({ where: { channel_orderRef: { channel, orderRef } } });
  await prisma.shipment.deleteMany({ where: { channel, orderRef } });
  revalidatePath("/admin/orders");
  if (gone) await logActivity("pesanan", "hapus resi", `${await describeOrder(channel, orderRef)}: ${gone.courier} ${gone.trackingNo}`, orderRef, user);
}
