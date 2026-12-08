import { orderNumber } from "@/lib/sales";
import { notFound } from "next/navigation";
import { requirePermission } from "@/actions/auth";
import { prisma } from "@/lib/prisma";
import { fetchLocalOrders, localAddress } from "@/lib/bawanghunay";
import { toWibDate } from "@/lib/period";
import { shippingWeight, type LabelData } from "@/lib/shipping";
import LabelSheet from "@/components/admin/LabelSheet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Cetak Label Pengiriman | Hunay Admin" };

const CHANNEL: Record<string, string> = {
  export: "hunayshallots.com",
  lokal: "bawanghunay.com",
  tiktok: "TikTok Shop",
  shopee: "Shopee",
  instagram: "Instagram",
  reseller: "Reseller / B2B",
  pos: "Penjualan langsung",
};

/** Shipping label for one order: filled from the order, editable before printing (nothing is saved). */
export default async function LabelPage({ searchParams }: { searchParams: Promise<{ src?: string; id?: string }> }) {
  const user = await requirePermission("viewOrders");
  const { src = "", id = "" } = await searchParams;
  // Kasir does not see website buyers' addresses (same rule as the orders page).
  if (user.role === "kasir" && (src === "export" || src === "lokal")) notFound();

  const products = await prisma.product.findMany({ select: { id: true, slug: true, nameId: true, weight: true, grossWeight: true } });
  // Parcel weight: each piece with its packaging.
  const weightOf = (match: (p: (typeof products)[number]) => boolean, qty: number) => {
    const p = products.find(match);
    return (p ? shippingWeight(p) : 0) * qty;
  };
  let data: LabelData | null = null;

  if (src === "export") {
    const o = await prisma.order.findUnique({ where: { id } });
    if (o) {
      const items = o.items as { id: string; name: string; quantity: number }[];
      data = {
        orderNo: orderNumber(o),
        channel: CHANNEL.export,
        date: toWibDate(o.createdAt),
        name: o.customerName,
        phone: o.whatsapp,
        address: [o.address, [o.city, o.state, o.postalCode].filter(Boolean).join(", "), o.country].filter(Boolean).join(", "),
        courier: "",
        items: items.map((i) => ({ name: i.name, quantity: i.quantity })),
        weight: o.totalWeight || items.reduce((s, i) => s + weightOf((p) => p.id === i.id, i.quantity), 0),
        note: o.notes ?? "",
      };
    }
  } else if (src === "lokal") {
    const o = (await fetchLocalOrders())?.find((x) => x.id === id);
    if (o) {
      const items = o.items ?? [];
      data = {
        orderNo: o.id,
        channel: CHANNEL.lokal,
        date: toWibDate(new Date(o.createdAt)),
        name: o.customer?.name ?? "",
        phone: o.customer?.phone ?? "",
        // Older bawanghunay.com orders have only the city: the address then comes from WhatsApp.
        address: localAddress(o.customer),
        courier: o.courier ?? "",
        items: items.map((i) => ({ name: i.productName, quantity: i.qty })),
        weight: items.reduce((s, i) => s + weightOf((p) => p.slug === i.slug || p.nameId === i.productName, i.qty), 0),
        note: "",
      };
    }
  } else {
    const o = await prisma.marketplaceOrder.findUnique({ where: { id } });
    if (o) {
      const items = o.items as { productId: string; name: string; quantity: number }[];
      data = {
        orderNo: o.externalId,
        channel: CHANNEL[o.channel] ?? o.channel,
        date: toWibDate(o.createdAt),
        name: o.customerName ?? "",
        phone: o.customerPhone ?? "",
        address: o.address ?? "",
        courier: "",
        items: items.map((i) => ({ name: i.name, quantity: i.quantity })),
        weight: items.reduce((s, i) => s + weightOf((p) => p.id === i.productId, i.quantity), 0),
        note: o.notes ?? "",
      };
    }
  }
  if (!data) notFound();
  const channel = src === "export" ? "hunayshallots" : src === "lokal" ? "bawanghunay" : (await prisma.marketplaceOrder.findUnique({ where: { id }, select: { channel: true } }))?.channel;
  const shipment = channel ? await prisma.shipment.findUnique({ where: { channel_orderRef: { channel, orderRef: id } } }) : null;
  if (shipment) data = { ...data, courier: shipment.courier, trackingNo: shipment.trackingNo };
  return <LabelSheet initial={data} />;
}
