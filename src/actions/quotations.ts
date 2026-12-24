"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { spreadDiscount } from "@/lib/voucher";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;
export type QuotationItem = { productId: string; code?: string | null; name: string; quantity: number; price: number };

const int = (v: FormDataEntryValue | null, max = 1_000_000_000) => {
  const n = Math.round(Number(String(v ?? "").replace(/\D/g, "")));
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0;
};
const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;

// The detail pages are addressed by number (/admin/quotation/QT-…), so refresh the whole branch.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function refresh(_id?: string) {
  revalidatePath("/admin/quotation", "layout");
}

export async function getQuotations() {
  await requireAdmin();
  return prisma.quotation.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
}

/** By number (QT-261222-01, the readable address) or by the internal id (older links). */
export async function getQuotation(key: string) {
  await requireAdmin();
  const k = String(key).trim().slice(0, 64); // the route param is already decoded
  return prisma.quotation.findFirst({ where: { OR: [{ number: k }, { id: k }] } });
}

/** Create, or update a draft / sent quotation (formData has id). Totals are worked out here. */
export async function saveQuotation(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const customerName = text(formData.get("customerName"), 120);
  if (!customerName) return { ok: false, message: "Isi nama pembeli." };

  const productIds = formData.getAll("productId").map(String);
  const qtys = formData.getAll("quantity");
  const prices = formData.getAll("price");
  const products = await prisma.product.findMany({ where: { id: { in: productIds.filter(Boolean) } }, select: { id: true, nameId: true, code: true } });
  const items: QuotationItem[] = [];
  for (let i = 0; i < productIds.length; i++) {
    const p = products.find((x) => x.id === productIds[i]);
    const quantity = int(qtys[i], 1_000_000);
    if (!p || quantity <= 0) continue;
    items.push({ productId: p.id, code: p.code, name: p.nameId, quantity, price: int(prices[i]) });
  }
  if (items.length === 0) return { ok: false, message: "Isi minimal satu produk dengan jumlahnya." };

  const shippingCost = int(formData.get("shippingCost"));
  const discount = int(formData.get("discount"));
  const subtotal = items.reduce((t, i) => t + i.price * i.quantity, 0);
  const total = Math.max(subtotal + shippingCost - discount, 0);
  // total is a 32-bit Int column.
  if (subtotal + shippingCost > 2_000_000_000) return { ok: false, message: "Total quotation terlalu besar." };
  if (discount > subtotal) return { ok: false, message: "Diskon lebih besar dari harga barang." };
  const valid = String(formData.get("validUntil") ?? "");
  const validUntil = startOf(isDate(valid) ? valid : addDays(toWibDate(new Date()), 14));
  const data = {
    customerName,
    company: text(formData.get("company"), 120),
    phone: text(formData.get("phone"), 30),
    address: text(formData.get("address"), 500),
    items,
    shippingCost,
    discount,
    total,
    paymentTerms: text(formData.get("paymentTerms"), 300),
    notes: text(formData.get("notes"), 1000),
    validUntil,
  };

  if (id) {
    const q = await prisma.quotation.findUnique({ where: { id }, select: { status: true, number: true } });
    if (!q) return { ok: false, message: "Quotation tidak ditemukan." };
    if (q.status === "diterima") return { ok: false, message: "Quotation yang sudah diterima tidak bisa diubah." };
    await prisma.quotation.update({ where: { id }, data });
    refresh(id);
    await logActivity("pesanan", "ubah quotation", `${q.number} · ${customerName} · ${formatIDR(total)}`, id, user);
    redirect(`/admin/quotation/${q.number}`);
  }

  // QT-yymmdd-NN, numbered per day; retry on a same-moment clash.
  const prefix = `QT-${toWibDate(new Date()).slice(2).replaceAll("-", "")}-`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const count = await prisma.quotation.count({ where: { number: { startsWith: prefix } } });
    try {
      const q = await prisma.quotation.create({
        data: { ...data, number: `${prefix}${String(count + 1 + attempt).padStart(2, "0")}`, createdBy: user.name },
      });
      refresh();
      await logActivity("pesanan", "buat quotation", `${q.number} · ${customerName} · ${formatIDR(total)}`, q.id, user);
      redirect(`/admin/quotation/${q.number}`);
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002" || attempt === 2) throw err;
    }
  }
  return { ok: false, message: "Gagal menyimpan, coba lagi." };
}

export async function setQuotationStatus(id: string, status: string) {
  const user = await requireAdmin();
  if (!["draft", "terkirim", "ditolak"].includes(status)) return;
  const q = await prisma.quotation.findUnique({ where: { id }, select: { number: true, status: true } });
  if (!q || q.status === "diterima") return;
  await prisma.quotation.update({ where: { id }, data: { status } });
  refresh(id);
  await logActivity("pesanan", "status quotation", `${q.number} → ${status}`, id, user);
}

/**
 * Accepted: the quotation becomes an order on the Reseller / B2B channel (status Baru, so it shows
 * in "Kebutuhan dari pesanan" and stock is only taken when it is processed).
 */
export async function acceptQuotation(id: string) {
  const user = await requireAdmin();
  const q = await prisma.quotation.findUnique({ where: { id } });
  if (!q || q.status === "diterima") return;
  const items = q.items as QuotationItem[];
  // The quotation discount is spread over the item prices (like a POS voucher), so sales reports
  // and margins show what the reseller really pays for the goods; shipping stays on top in total.
  const orderItems = spreadDiscount(
    items.map((i) => ({ productId: i.productId, name: i.name, quantity: i.quantity, price: i.price })),
    Math.min(q.discount ?? 0, items.reduce((t, i) => t + i.price * i.quantity, 0)),
  );
  const order = await prisma.$transaction(async (tx) => {
    // Claim the quotation first: a double click must not create two orders.
    const claimed = await tx.quotation.updateMany({ where: { id, status: { not: "diterima" } }, data: { status: "diterima" } });
    if (!claimed.count) return null;
    const order = await tx.marketplaceOrder.create({
      data: {
        channel: "reseller",
        externalId: q.number,
        paymentMethod: "transfer",
        customerName: q.company ? `${q.customerName} (${q.company})` : q.customerName,
        customerPhone: q.phone,
        address: q.address,
        items: orderItems,
        total: q.total,
        notes: [`Dari quotation ${q.number}`, q.shippingCost ? `ongkir ${formatIDR(q.shippingCost)}` : "", q.discount ? `diskon ${formatIDR(q.discount)}` : "", q.notes]
          .filter(Boolean)
          .join(" · "),
        status: "baru",
      },
    });
    await tx.quotation.update({ where: { id }, data: { orderId: order.id } });
    return order;
  });
  if (!order) return;
  refresh(id);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/production");
  await logActivity("pesanan", "quotation diterima", `${q.number} → pesanan Reseller · ${q.customerName} · ${formatIDR(q.total)}`, order.id, user);
  redirect(`/admin/orders?source=reseller&info=${encodeURIComponent(`Quotation ${q.number} menjadi pesanan Reseller (status Baru).`)}`);
}

export async function deleteQuotation(id: string) {
  const user = await requireAdmin();
  const q = await prisma.quotation.findUnique({ where: { id }, select: { number: true, status: true } });
  if (!q || q.status === "diterima") return;
  await prisma.quotation.delete({ where: { id } });
  refresh();
  await logActivity("pesanan", "hapus quotation", q.number, id, user);
  redirect("/admin/quotation");
}
