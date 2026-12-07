"use server";

import { markPaidWhenDone } from "@/lib/payments-server";
import { logActivity } from "@/lib/activity";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { requirePermission } from "@/actions/auth";
import { revalidatePath } from "next/cache";
import { isStatus, LOCAL_STATUSES } from "@/lib/status";
import { fetchLocalOrders, setLocalOrderStatus } from "@/lib/bawanghunay";
import { applyStock, syncStock } from "@/lib/stock";
import { resolveLocalProductId } from "@/lib/sales";

export type OrderItemInput = { id: string; name: string; quantity: number; price: number; weight: number };

export type OrderInput = {
  customerName: string;
  whatsapp: string;
  address: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country: string;
  notes: string;
  items: OrderItemInput[];
  totalWeight: number;
  subtotal: number;
  shippingEstimate: number | null;
};

const MAX_PER_HOUR = 10;

function clean(value: unknown, max = 200): string {
  return String(value ?? "").trim().slice(0, max);
}

function toInt(value: unknown, max = 1_000_000_000): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
}

// Called fire-and-forget from /cart right before WhatsApp opens: the WhatsApp
// message stays the real order channel, this just keeps a record in admin.
export async function submitOrder(input: OrderInput): Promise<{ ok: boolean }> {
  const customerName = clean(input.customerName, 120);
  const whatsapp = clean(input.whatsapp, 40);
  const address = clean(input.address, 1000);
  const country = clean(input.country, 80);
  const city = clean(input.city, 80);
  const state = clean(input.state, 80);
  const postalCode = clean(input.postalCode, 12);
  const notes = clean(input.notes, 1000);
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 50).map((i) => ({
    id: clean(i.id, 60),
    name: clean(i.name, 160),
    quantity: toInt(i.quantity, 999),
    price: toInt(i.price),
    weight: toInt(i.weight, 100_000),
  }));

  if (!customerName || !whatsapp || !address || !country || items.length === 0) return { ok: false };

  // Rate limit per IP. If Redis is down, keep the order rather than lose it.
  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for") || h.get("x-real-ip") || "unknown").split(",")[0].trim();
    const key = `ratelimit:order:${ip}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60 * 60);
    if (count > MAX_PER_HOUR) return { ok: false };
  } catch {
    /* ignore */
  }

  try {
    await prisma.order.create({
      data: {
        customerName,
        whatsapp,
        address,
        city: city || null,
        state: state || null,
        postalCode: postalCode || null,
        country,
        notes: notes || null,
        items,
        totalWeight: toInt(input.totalWeight),
        subtotal: toInt(input.subtotal),
        shippingEstimate: input.shippingEstimate == null ? null : toInt(input.shippingEstimate),
      },
    });
    return { ok: true };
  } catch (err) {
    console.error("[order] save failed", err);
    return { ok: false };
  }
}

export async function getOrders() {
  await requirePermission("viewOrders");
  return prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
}

/** All orders in [start, end) — for reports, which must not be cut off by the list limit. */
export async function getOrdersBetween(start: Date, end: Date) {
  await requirePermission("viewOrders");
  return prisma.order.findMany({ where: { createdAt: { gte: start, lt: end } } });
}

export async function updateOrderStatus(id: string, status: string) {
  const user = await requirePermission("changeOrderStatus");
  if (!isStatus(status)) return;
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.update({
      where: { id },
      data: { status, handledBy: status === "new" ? null : user.name },
    });
    const items = (order.items as OrderItemInput[]).map((i) => ({ productId: i.id, quantity: i.quantity }));
    await applyStock(tx, "hunayshallots", id, items, status);
  });
  await logActivity("pesanan", "ubah status", `hunayshallots ${id} → ${status}`, id, user);
  await markPaidWhenDone("hunayshallots", id, status, null, user);
  revalidatePath("/admin/cash");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}

// Orders from bawanghunay.com live in that site's own storage; update them through its internal API.
export async function updateLocalOrderStatus(id: string, status: string) {
  const user = await requirePermission("changeOrderStatus");
  if (!LOCAL_STATUSES.some((s) => s.value === status)) return;
  const ok = await setLocalOrderStatus(id, status, user.name);
  if (!ok) throw new Error("Gagal mengubah status pesanan bawanghunay.com");

  const order = (await fetchLocalOrders())?.find((o) => o.id === id);
  if (order) await syncStock("bawanghunay", id, await resolveLocalItems(order.items ?? []), status);
  await logActivity("pesanan", "ubah status", `bawanghunay ${id} → ${status}`, id, user);
  await markPaidWhenDone("bawanghunay", id, status, order?.paymentMethod ?? null, user);
  revalidatePath("/admin/cash");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}

async function resolveLocalItems(items: { slug?: string; productName: string; qty: number }[]) {
  const products = await prisma.product.findMany({ select: { id: true, slug: true, nameId: true } });
  return items.map((i) => ({ productId: resolveLocalProductId(products, i), quantity: i.qty }));
}
