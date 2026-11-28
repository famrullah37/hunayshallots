"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireTeam } from "@/actions/auth";
import { MARKETPLACE_STATUSES, PAYMENT_METHODS } from "@/lib/status";
import { syncStock, type StockChannel } from "@/lib/stock";

export type MarketplaceItem = { productId: string; name: string; quantity: number; price: number };

const CHANNELS = ["tiktok", "shopee", "pos"];

function toInt(value: FormDataEntryValue | null, max = 1_000_000_000) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
}

function posStamp() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

export async function getMarketplaceOrders() {
  await requireTeam();
  return prisma.marketplaceOrder.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
}

export async function createMarketplaceOrder(formData: FormData) {
  const user = await requireTeam();
  const channel = String(formData.get("channel") ?? "");
  const status = String(formData.get("status") ?? "baru");
  // POS sales often have no receipt number: number them by time, e.g. POS-20261128-1405.
  const externalId =
    String(formData.get("externalId") ?? "").trim().slice(0, 80) ||
    (channel === "pos" ? `POS-${posStamp()}` : "");
  if (!CHANNELS.includes(channel) || !externalId) throw new Error("Kanal dan nomor pesanan wajib diisi");
  const payment = String(formData.get("paymentMethod") ?? "");
  const paymentMethod =
    channel === "pos" && PAYMENT_METHODS.some((m) => m.value === payment) ? payment : null;
  if (!MARKETPLACE_STATUSES.some((s) => s.value === status)) throw new Error("Status tidak valid");

  const productIds = formData.getAll("productId").map(String);
  const quantities = formData.getAll("quantity");
  const prices = formData.getAll("price");
  const products = await prisma.product.findMany({ where: { id: { in: productIds } } });
  const items: MarketplaceItem[] = productIds
    .map((productId, idx) => {
      const product = products.find((p) => p.id === productId);
      return {
        productId,
        name: product?.nameId ?? "",
        quantity: toInt(quantities[idx], 9999),
        price: toInt(prices[idx]),
      };
    })
    .filter((i) => i.name && i.quantity > 0);
  if (items.length === 0) throw new Error("Tambahkan minimal satu produk");

  const order = await prisma.marketplaceOrder.create({
    data: {
      channel,
      externalId,
      paymentMethod,
      customerName: String(formData.get("customerName") ?? "").trim().slice(0, 120) || null,
      items,
      total: items.reduce((sum, i) => sum + i.price * i.quantity, 0),
      notes: String(formData.get("notes") ?? "").trim().slice(0, 1000) || null,
      status,
      handledBy: status === "baru" ? null : user.name,
    },
  });
  await syncStock(channel as StockChannel, order.id, items, status);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/stock");
  redirect("/admin/orders");
}

export async function updateMarketplaceOrderStatus(id: string, status: string) {
  const user = await requireTeam();
  if (!MARKETPLACE_STATUSES.some((s) => s.value === status)) return;
  const order = await prisma.marketplaceOrder.update({
    where: { id },
    data: { status, handledBy: status === "baru" ? null : user.name },
  });
  await syncStock(order.channel as StockChannel, id, order.items as MarketplaceItem[], status);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/stock");
}
