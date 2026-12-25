"use server";

import { describeOrder, statusText } from "@/lib/order-ref";
import { markPaidWhenDone } from "@/lib/payments-server";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { accountForPayment } from "@/lib/accounts-server";
import { requirePermission } from "@/actions/auth";
import { can, type Role } from "@/lib/roles";
import { MARKETPLACE_STATUSES, PAYMENT_METHODS, STOCK_OUT_STATUSES } from "@/lib/status";
import { StockShortage, applyStock, isStockShortage, type StockChannel } from "@/lib/stock";
import { findUsableVoucher } from "@/lib/voucher-server";
import { spreadDiscount, voucherDiscount } from "@/lib/voucher";
import { formatIDR } from "@/lib/currency";
import { isPaket } from "@/lib/paket";
import { dpRequired, isDepositChannel } from "@/lib/deposit";
import { getDpPercent } from "@/lib/deposit-server";

export type MarketplaceItem = { productId: string; name: string; quantity: number; price: number };

const CHANNELS = ["tiktok", "shopee", "instagram", "reseller", "pos"];
// Sold directly (shop counter or Instagram DM): no marketplace order number, no platform fee,
// and the payment method (tunai / transfer / QRIS) is recorded.
const DIRECT = ["pos", "instagram", "reseller"];
const AUTO_PREFIX: Record<string, string> = { pos: "POS", instagram: "IG", reseller: "RS" };
const MAX_ITEMS = 50;

function toInt(value: FormDataEntryValue | number | null | undefined, max = 1_000_000_000) {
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

/** Orders without the buyer's phone and address for roles that may not see them. */
function hideContact<T extends { customerPhone: string | null; address: string | null }>(rows: T[], role: Role): T[] {
  return can(role, "viewBuyerContact") ? rows : rows.map((o) => ({ ...o, customerPhone: null, address: null }));
}

export async function getMarketplaceOrders() {
  const user = await requirePermission("viewOrders");
  return hideContact(await prisma.marketplaceOrder.findMany({ orderBy: { createdAt: "desc" }, take: 500 }), user.role);
}

/** All manual orders in [start, end) — for reports, which must not be cut off by the list limit. */
export async function getMarketplaceOrdersBetween(start: Date, end: Date) {
  const user = await requirePermission("viewOrders");
  return hideContact(await prisma.marketplaceOrder.findMany({ where: { createdAt: { gte: start, lt: end } } }), user.role);
}

export async function createMarketplaceOrder(formData: FormData) {
  const user = await requirePermission("recordManualOrders");
  const channel = String(formData.get("channel") ?? "");
  let status = String(formData.get("status") ?? "baru");
  // POS sales often have no receipt number: number them by time, e.g. POS-20261128-1405.
  const externalId =
    String(formData.get("externalId") ?? "").trim().slice(0, 80) ||
    // Random suffix: two cashiers saving in the same second must not collide with the duplicate check.
    (AUTO_PREFIX[channel] ? `${AUTO_PREFIX[channel]}-${posStamp()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}` : "");
  if (!CHANNELS.includes(channel) || !externalId) throw new Error("Kanal dan nomor pesanan wajib diisi");
  // This form takes the price from the browser; POS sales always use the list price (createPosSale).
  if (channel === "pos") throw new Error("Penjualan langsung dicatat lewat layar POS.");
  const payment = String(formData.get("paymentMethod") ?? "");
  const paymentMethod =
    DIRECT.includes(channel) && PAYMENT_METHODS.some((m) => m.value === payment) ? payment : null;
  if (!MARKETPLACE_STATUSES.some((s) => s.value === status)) throw new Error("Status tidak valid");
  // Reseller / B2B: nothing is paid yet when the order is recorded, so it waits for the DP.
  if (isDepositChannel(channel) && status !== "batal") status = "baru";

  const productIds = formData.getAll("productId").map(String).slice(0, MAX_ITEMS);
  const quantities = formData.getAll("quantity");
  const prices = formData.getAll("price");
  // Paket satuan only go inside a box: they are never sold on their own.
  const products = await prisma.product.findMany({ where: { id: { in: productIds } } });
  if (products.some((p) => isPaket(p.category))) throw new Error("Paket satuan tidak dijual sendiri; jual box-nya.");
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
  // total is a 32-bit Int column.
  if (items.reduce((sum, i) => sum + i.price * i.quantity, 0) > 2_000_000_000) throw new Error("Total pesanan terlalu besar");

  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  // What TikTok Shop / Shopee keep; never more than the order itself.
  const platformFee = DIRECT.includes(channel) ? 0 : Math.min(toInt(formData.get("platformFee")), total);

  // The same marketplace order entered twice (or a double-clicked Save) would deduct stock twice.
  const duplicate = await prisma.marketplaceOrder.findFirst({ where: { channel, externalId } });
  if (duplicate) throw new Error(`Pesanan ${externalId} sudah pernah dicatat`);

  // Not enough stock to process it now: still record the order (status Baru), so it shows in
  // "Kebutuhan dari pesanan" and production knows what to make. POS sales need the goods at hand.
  let waiting = "";
  if (channel !== "pos" && STOCK_OUT_STATUSES.has(status)) {
    const need = new Map<string, number>();
    for (const i of items) if (i.productId) need.set(i.productId, (need.get(i.productId) ?? 0) + i.quantity);
    const stock = await prisma.product.findMany({ where: { id: { in: [...need.keys()] } }, select: { id: true, nameId: true, stock: true } });
    const short = stock.filter((p) => p.stock < need.get(p.id)!);
    if (short.length) {
      status = "baru";
      waiting = `Pesanan ${externalId} dicatat sebagai Baru (menunggu stok): ${short.map((p) => `${p.nameId} butuh ${need.get(p.id)}, stok ${Math.max(p.stock, 0)}`).join("; ")}.`;
    }
  }

  try {
  await prisma.$transaction(async (tx) => {
    const order = await tx.marketplaceOrder.create({
      data: {
        channel,
        externalId,
        paymentMethod,
        customerName: String(formData.get("customerName") ?? "").trim().slice(0, 120) || null,
        customerPhone: String(formData.get("customerPhone") ?? "").trim().slice(0, 30) || null,
        address: String(formData.get("address") ?? "").trim().slice(0, 1000) || null,
        items,
        total,
        platformFee,
        notes: String(formData.get("notes") ?? "").trim().slice(0, 1000) || null,
        status,
        handledBy: status === "baru" ? null : user.name,
        completedAt: status === "selesai" ? new Date() : null,
      },
    });
    await applyStock(tx, channel as StockChannel, order.id, items, status);
    // POS sales are paid on the spot; other orders recorded as Selesai are done and paid too.
    if ((channel === "pos" && status !== "batal") || (channel !== "pos" && status === "selesai")) {
      await tx.orderPayment.create({
        data: { channel, orderRef: order.id, paidBy: user.name, accountId: await accountForPayment(tx, channel, paymentMethod) },
      });
    }
  });
  } catch (e) {
    // Not enough stock for a processed order: back to the form with the reason.
    if (isStockShortage(e)) redirect(`/admin/orders/new?stok=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/admin/orders");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/stock");
  await logActivity("pesanan", "catat pesanan", `${channel} ${externalId} · ${formatIDR(total)} · ${items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}`, null, user);
  redirect(waiting ? `/admin/orders?info=${encodeURIComponent(waiting)}` : "/admin/orders");
}

export type PosSaleInput = {
  items: { productId: string; quantity: number; price: number }[];
  paymentMethod: string;
  /** Cash handed over, for Tunai; used for the change on the receipt. */
  cashReceived?: number;
  customerName?: string;
  customerPhone?: string;
  /** Voucher code typed at the till; checked and counted again here. */
  voucherCode?: string;
};
export type PosReceipt = {
  receiptNo: string;
  date: string; // ISO
  cashier: string;
  /** As rung up, before the voucher. */
  items: MarketplaceItem[];
  subtotal: number;
  voucher: { code: string; discount: number } | null;
  total: number;
  paymentMethod: string;
  cashReceived: number | null;
  change: number | null;
  customerName: string | null;
};

/** Sale from the POS screen: done and paid on the spot. Returns the receipt instead of redirecting. */
export async function createPosSale(
  input: PosSaleInput,
): Promise<{ ok: true; receipt: PosReceipt } | { ok: false; error: string }> {
  // Cashier accounts only (an admin at the till signs in with their own kasir account).
  const user = await requirePermission("usePos");
  const paymentMethod = PAYMENT_METHODS.some((m) => m.value === input.paymentMethod) ? input.paymentMethod : "tunai";

  const lines = (Array.isArray(input.items) ? input.items : []).slice(0, MAX_ITEMS);
  const products = (await prisma.product.findMany({ where: { id: { in: lines.map((l) => String(l.productId)) } } })).filter(
    (p) => p.showInPos && !isPaket(p.category),
  );
  const items: MarketplaceItem[] = lines
    .map((l) => {
      const product = products.find((p) => p.id === l.productId);
      // Always the list price, whatever the screen sent; discounts go through a voucher.
      const price = product?.price ?? 0;
      return { productId: String(l.productId), name: product?.nameId ?? "", quantity: toInt(l.quantity, 9999), price };
    })
    .filter((i) => i.name && i.quantity > 0);
  // A line whose product is gone or no longer sold at the till: refuse rather than drop it
  // from the receipt while the buyer pays for it.
  const unsold = lines.filter((l) => toInt(l.quantity, 9999) > 0 && !products.some((p) => p.id === String(l.productId)));
  if (unsold.length) return { ok: false, error: "Ada barang yang tidak lagi dijual di POS. Muat ulang halaman kasir, lalu ulangi." };
  if (items.length === 0) return { ok: false, error: "Keranjang masih kosong" };
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  if (subtotal > 2_000_000_000) return { ok: false, error: "Total terlalu besar" };

  // Voucher: checked here again (the screen only previews it). The discount is spread over the
  // stored item prices, so reports, HPP margins and receivables all see the net sale.
  let voucher: { id: string; code: string; discount: number } | null = null;
  if (String(input.voucherCode ?? "").trim()) {
    const found = await findUsableVoucher(String(input.voucherCode));
    if ("error" in found) return { ok: false, error: found.error };
    const discount = voucherDiscount(found.rule, subtotal);
    if (discount <= 0)
      return { ok: false, error: `Belanja minimal Rp ${found.rule.minPurchase.toLocaleString("id-ID")} untuk voucher ${found.rule.code}.` };
    voucher = { id: found.id, code: found.rule.code, discount };
  }
  const total = subtotal - (voucher?.discount ?? 0);
  const storedItems = voucher ? spreadDiscount(items, voucher.discount) : items;

  const cashReceived = paymentMethod === "tunai" && input.cashReceived ? toInt(input.cashReceived) : null;
  if (cashReceived !== null && cashReceived < total) return { ok: false, error: "Uang diterima kurang dari total" };
  const change = cashReceived !== null ? cashReceived - total : null;

  const receiptNo = `POS-${posStamp()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const customerName = String(input.customerName ?? "").trim().slice(0, 120) || null;
  const status = "selesai";
  let order;
  try {
  order = await prisma.$transaction(async (tx) => {
    const order = await tx.marketplaceOrder.create({
      data: {
        channel: "pos",
        externalId: receiptNo,
        paymentMethod,
        customerName,
        customerPhone: String(input.customerPhone ?? "").trim().slice(0, 30) || null,
        items: storedItems,
        total,
        voucherCode: voucher?.code ?? null,
        discount: voucher?.discount ?? 0,
        notes:
          [
            voucher ? `Voucher ${voucher.code} −${formatIDR(voucher.discount)} (subtotal ${formatIDR(subtotal)})` : null,
            cashReceived !== null ? `Tunai diterima ${formatIDR(cashReceived)}, kembalian ${formatIDR(change!)}` : null,
          ]
            .filter(Boolean)
            .join(" · ") || null,
        status,
        handledBy: user.name,
      },
    });
    if (voucher) {
      // Count the use; two tills using the last one at the same moment: only one gets it.
      const { count } = await tx.voucher.updateMany({
        where: { id: voucher.id, isActive: true, OR: [{ quota: null }, { used: { lt: tx.voucher.fields.quota } }] },
        data: { used: { increment: 1 } },
      });
      if (!count) throw new StockShortage(`Kuota voucher ${voucher.code} baru saja habis.`);
    }
    await applyStock(tx, "pos", order.id, items, status);
    await tx.orderPayment.create({
      data: { channel: "pos", orderRef: order.id, paidBy: user.name, accountId: await accountForPayment(tx, "pos", paymentMethod) },
    });
    return order;
  });
  } catch (e) {
    if (isStockShortage(e)) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath("/admin/orders");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/stock");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/customers");
  revalidatePath("/admin/pos");
  await logActivity(
    "pos",
    "penjualan",
    `${receiptNo} · ${formatIDR(total)} ${paymentMethod} · ${items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}${voucher ? ` · voucher ${voucher.code} −${formatIDR(voucher.discount)}` : ""}`,
    order.id,
    user,
  );

  return {
    ok: true,
    receipt: {
      receiptNo,
      date: order.createdAt.toISOString(),
      cashier: user.name,
      items,
      subtotal,
      voucher: voucher ? { code: voucher.code, discount: voucher.discount } : null,
      total,
      paymentMethod,
      cashReceived,
      change,
      customerName,
    },
  };
}

/** Buyer name/phone are often known only after the order is recorded (e.g. TikTok hides the number). */
/** The final marketplace fee is also often known only after the payout. */
export async function updateMarketplaceCustomer(id: string, formData: FormData) {
  await requirePermission("editCustomer");
  const order = await prisma.marketplaceOrder.findUnique({ where: { id }, select: { channel: true, total: true } });
  if (!order) return;
  await prisma.marketplaceOrder.update({
    where: { id },
    data: {
      customerName: String(formData.get("customerName") ?? "").trim().slice(0, 120) || null,
      customerPhone: String(formData.get("customerPhone") ?? "").trim().slice(0, 30) || null,
      ...(!DIRECT.includes(order.channel) && formData.has("platformFee")
        ? { platformFee: Math.min(toInt(formData.get("platformFee")), order.total) }
        : {}),
    },
  });
  revalidatePath("/admin/orders");
  revalidatePath("/admin/customers");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/cash");
  await logActivity("pesanan", "ubah pembeli", `${await describeOrder(order.channel, id)}: ${String(formData.get("customerName") ?? "").trim() || "-"}`, id);
}

/**
 * Reseller / B2B: Diproses only after a DP of at least the set percentage, Dikirim / Selesai
 * only once Lunas, unless tempo was allowed for the order. Returns the reason when refused.
 */
async function depositGate(id: string, status: string): Promise<string | null> {
  if (status === "baru" || status === "batal") return null;
  const order = await prisma.marketplaceOrder.findUnique({ where: { id }, select: { channel: true, total: true, platformFee: true, allowTempo: true } });
  if (!order || !isDepositChannel(order.channel) || order.allowTempo) return null;
  const paid = await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel: order.channel, orderRef: id } } });
  if (paid) return null;
  const due = Math.max(order.total - order.platformFee, 0);
  const sofar = (await prisma.orderInstallment.aggregate({ where: { channel: order.channel, orderRef: id }, _sum: { amount: true } }))._sum.amount ?? 0;
  if (status === "diproses") {
    const percent = await getDpPercent();
    const need = dpRequired(due, percent);
    return sofar >= need ? null : `Belum bisa Diproses: DP minimal ${percent}% (${formatIDR(need)}) belum dibayar${sofar ? `, baru ${formatIDR(sofar)}` : ""}. Catat DP-nya dulu.`;
  }
  return `Belum bisa ${status === "dikirim" ? "Dikirim" : "Selesai"}: belum lunas (sisa ${formatIDR(due - sofar)}). Catat pelunasannya, atau Admin / Keuangan memberi izin tempo.`;
}

/** Returns a message when the change is refused (e.g. not enough stock). */
export async function updateMarketplaceOrderStatus(id: string, status: string, rawReason?: string): Promise<string | void> {
  const user = await requirePermission("changeOrderStatus");
  if (!MARKETPLACE_STATUSES.some((s) => s.value === status)) return;
  // A POS sale is paid on the spot: cancelling one lowers the expected drawer cash, so a cashier
  // could keep the money without a difference showing. Only the admin changes its status.
  const reason = typeof rawReason === "string" ? rawReason.trim().slice(0, 200) : "";
  const target = await prisma.marketplaceOrder.findUnique({ where: { id }, select: { channel: true } });
  if (target?.channel === "pos") {
    if (user.role !== "admin") return "Status penjualan POS hanya bisa diubah oleh Admin.";
    if (status === "batal" && reason.length < 5) return "Tulis alasan pembatalannya (minimal 5 huruf).";
  }
  const refused = await depositGate(id, status);
  if (refused) return refused;
  let order;
  try {
  order = await prisma.$transaction(async (tx) => {
    const before = await tx.marketplaceOrder.findUnique({ where: { id }, select: { status: true, completedAt: true } });
    // Received by the buyer: the payout clock (TikTok / Shopee) starts on the first Selesai.
    const completedAt = status === "selesai" ? (before?.completedAt ?? new Date()) : null;
    const order = await tx.marketplaceOrder.update({
      where: { id },
      data: { status, handledBy: status === "baru" ? null : user.name, completedAt },
    });
    await applyStock(tx, order.channel as StockChannel, id, order.items as MarketplaceItem[], status);
    // A cancelled sale gives its voucher use back; un-cancelling takes it again.
    if (order.voucherCode && before && (before.status === "batal") !== (status === "batal")) {
      await tx.voucher.updateMany({
        where: { code: order.voucherCode, ...(status === "batal" ? { used: { gt: 0 } } : {}) },
        data: { used: { increment: status === "batal" ? -1 : 1 } },
      });
    }
    return order;
  });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  await logActivity("pesanan", "ubah status", `${await describeOrder(order.channel, id)} → ${statusText(status)}${reason ? ` · alasan: ${reason}` : ""}`, id, user);
  await markPaidWhenDone(order.channel, id, status, order.paymentMethod, user);
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/stock");
}
