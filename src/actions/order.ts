"use server";

import { statusText, describeOrder } from "@/lib/order-ref";
import { markPaidWhenDone } from "@/lib/payments-server";
import { logActivity } from "@/lib/activity";
import { headers } from "next/headers";
import { clientIp } from "@/lib/client-ip";
import { withExportPrice } from "@/lib/exportPrice";
import { shippingWeight } from "@/lib/shipping";
import { prisma } from "@/lib/prisma";
import { nextDocNumber } from "@/lib/doc-number";
import { redis } from "@/lib/redis";
import { requirePermission } from "@/actions/auth";
import { can, type Role } from "@/lib/roles";
import { revalidatePath } from "next/cache";
import { isStatus, LOCAL_STATUSES } from "@/lib/status";
import { fetchLocalOrders, setLocalOrderStatus } from "@/lib/bawanghunay";
import { applyStock, isStockShortage, syncStock } from "@/lib/stock";
import { STOCK_OUT_STATUSES } from "@/lib/status";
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
  const wanted = (Array.isArray(input.items) ? input.items : []).slice(0, 50).map((i) => ({
    id: clean(i.id, 60),
    quantity: toInt(i.quantity, 999),
  })).filter((i) => i.id && i.quantity > 0);

  if (!customerName || !whatsapp || !address || !country || wanted.length === 0) return { ok: false };

  // Name, price and weight come from the database, never from the browser: the cart could be
  // edited to send any price, and these numbers feed sales reports and receivables.
  const products = await prisma.product
    .findMany({ where: { id: { in: wanted.map((i) => i.id) }, isActive: true } })
    .catch(() => []);
  const byId = new Map(products.map((p) => [p.id, withExportPrice(p)]));
  const items = wanted.flatMap((i) => {
    const p = byId.get(i.id);
    return p ? [{ id: p.id, name: p.nameEn, quantity: i.quantity, price: p.price, weight: shippingWeight(p) }] : [];
  });
  if (items.length === 0) return { ok: false };
  const totalWeight = items.reduce((sum, i) => sum + i.weight * i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);

  // Rate limit per IP. If Redis is down, keep the order rather than lose it.
  try {
    const h = await headers();
    const ip = clientIp(h);
    const key = `ratelimit:order:${ip}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60 * 60);
    if (count > MAX_PER_HOUR) return { ok: false };
  } catch {
    /* ignore */
  }

  // HS-yymmdd-NN, numbered per day; two buyers at the same moment wait for each other (doc-number lock).
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await prisma.$transaction(async (tx) =>
        tx.order.create({
        data: {
          number: await nextDocNumber(tx, "HS", async (t, prefix) =>
            (await t.order.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } })).map((x) => x.number),
          ),
          customerName,
          whatsapp,
          address,
          city: city || null,
          state: state || null,
          postalCode: postalCode || null,
          country,
          notes: notes || null,
          items,
          totalWeight,
          subtotal,
          shippingEstimate: input.shippingEstimate == null ? null : toInt(input.shippingEstimate),
        },
        }),
      );
      return { ok: true };
    } catch (err) {
      if ((err as { code?: string }).code === "P2002" && attempt < 2) continue;
      console.error("[order] save failed", err);
      return { ok: false };
    }
  }
  return { ok: false };
}

/** Orders without the buyer's phone and address for roles that may not see them. */
function hideContact<T extends { whatsapp: string; address: string; postalCode: string | null }>(rows: T[], role: Role): T[] {
  return can(role, "viewBuyerContact") ? rows : rows.map((o) => ({ ...o, whatsapp: "", address: "", postalCode: null }));
}

export async function getOrders() {
  const user = await requirePermission("viewOrders");
  return hideContact(await prisma.order.findMany({ orderBy: { createdAt: "desc" }, take: 500 }), user.role);
}

/** All orders in [start, end) — for reports, which must not be cut off by the list limit. */
export async function getOrdersBetween(start: Date, end: Date) {
  const user = await requirePermission("viewOrders");
  return hideContact(await prisma.order.findMany({ where: { createdAt: { gte: start, lt: end } } }), user.role);
}

/** Returns a message when the change is refused (e.g. not enough stock). */
export async function updateOrderStatus(id: string, status: string): Promise<string | void> {
  const user = await requirePermission("changeOrderStatus");
  if (!isStatus(status)) return;
  try {
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.update({
      where: { id },
      data: { status, handledBy: status === "new" ? null : user.name },
    });
    const items = (order.items as OrderItemInput[]).map((i) => ({ productId: i.id, quantity: i.quantity }));
    await applyStock(tx, "hunayshallots", id, items, status);
  });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  await logActivity("pesanan", "ubah status", `${await describeOrder("hunayshallots", id)} → ${statusText(status)}`, id, user);
  await markPaidWhenDone("hunayshallots", id, status, null, user);
  revalidatePath("/admin/cash");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}

// Orders from bawanghunay.com live in that site's own storage; update them through its internal API.
export async function updateLocalOrderStatus(id: string, status: string): Promise<string | void> {
  const user = await requirePermission("changeOrderStatus");
  if (!LOCAL_STATUSES.some((s) => s.value === status)) return;
  const order = (await fetchLocalOrders())?.find((o) => o.id === id);
  const items = order ? await resolveLocalItems(order.items ?? []) : [];
  // The status lives on bawanghunay.com: check the stock before changing it there.
  if (STOCK_OUT_STATUSES.has(status) && order) {
    const already = await prisma.stockDeduction.findUnique({ where: { channel_orderRef: { channel: "bawanghunay", orderRef: id } } });
    if (!already) {
      const need = new Map<string, number>();
      for (const i of items) if (i.productId) need.set(i.productId, (need.get(i.productId) ?? 0) + i.quantity);
      const products = await prisma.product.findMany({ where: { id: { in: [...need.keys()] } }, select: { id: true, nameId: true, stock: true } });
      const short = products.filter((p) => p.stock < need.get(p.id)!);
      if (short.length)
        return `Stok tidak cukup: ${short.map((p) => `${p.nameId} (butuh ${need.get(p.id)}, stok ${Math.max(p.stock, 0)})`).join(", ")}.`;
    }
  }
  const ok = await setLocalOrderStatus(id, status, user.name);
  if (!ok) return "Gagal mengubah status pesanan bawanghunay.com. Coba lagi.";

  if (order) {
    try {
      await syncStock("bawanghunay", id, items, status);
    } catch (e) {
      if (!isStockShortage(e)) throw e;
      // Stock changed in between: put the status on bawanghunay.com back.
      await setLocalOrderStatus(id, order.status, user.name);
      return e.message;
    }
  }
  await logActivity(
    "pesanan",
    "ubah status",
    `bawanghunay.com ${id}${order?.customer?.name ? ` (${order.customer.name})` : ""} → ${statusText(status)}`,
    id,
    user,
  );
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
