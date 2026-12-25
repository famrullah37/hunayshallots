"use server";

import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireTeam } from "@/actions/auth";
import { saveProductCost } from "@/actions/costs";
import { PAKET_CATEGORY } from "@/lib/paket";
import { normalizeItemCode, productCodePrefix } from "@/lib/item-code";
import { resolveItemCode } from "@/lib/item-code-server";

/**
 * Save the product with its kode barang in one transaction (the code check holds a lock until
 * the row is written, so two saves cannot end with the same code). Typed code, or the next
 * number for the category when empty. Throws when the code is taken.
 */
async function withCode<T>(formData: FormData, category: string, exceptId: string | undefined, write: (tx: Prisma.TransactionClient, code: string) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    const r = await resolveItemCode(tx, "product", normalizeItemCode(formData.get("code")), productCodePrefix(category), exceptId);
    if ("error" in r) throw new Error(r.error);
    return write(tx, r.code);
  });
}

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/** Empty field → null (export price falls back to the retail price). Negative or absurd → null. */
function optionalInt(value: FormDataEntryValue | null, max = 1_000_000_000) {
  const n = parseInt(String(value ?? ""), 10);
  return Number.isNaN(n) || n < 0 || n > max ? null : n;
}

const CATEGORIES = ["bawang-putih", "bawang-merah", "sambal", "dagangan", PAKET_CATEGORY];
const text = (formData: FormData, key: string, max: number) => String(formData.get(key) ?? "").trim().slice(0, max);

/**
 * Product fields from the form, checked: names required, prices and weights whole numbers
 * from 0, a known category, and an image that is a web address or a path on this site.
 * Throws with a readable message (the form shows the error page) instead of saving bad data.
 */
function readProduct(formData: FormData) {
  const nameId = text(formData, "nameId", 160);
  const nameEn = text(formData, "nameEn", 160);
  const price = parseInt(String(formData.get("price") ?? ""), 10);
  const weight = parseInt(String(formData.get("weight") || "0"), 10);
  const category = String(formData.get("category") ?? "");
  const imageUrl = text(formData, "imageUrl", 500);
  if (!nameId || !nameEn) throw new Error("Nama produk (Indonesia dan Inggris) wajib diisi.");
  if (!Number.isFinite(price) || price < 0 || price > 1_000_000_000) throw new Error("Harga tidak valid.");
  if (!Number.isFinite(weight) || weight < 0 || weight > 1_000_000) throw new Error("Berat tidak valid.");
  if (!CATEGORIES.includes(category)) throw new Error("Kategori tidak dikenal.");
  if (imageUrl && !/^(https:\/\/|\/(?!\/))/.test(imageUrl)) throw new Error("Alamat gambar harus diawali https:// atau /.");
  // A paket satuan is only used inside a box: never on the website or in the POS.
  const paket = category === PAKET_CATEGORY;
  return {
    nameId,
    nameEn,
    descriptionId: text(formData, "descriptionId", 5000) || null,
    descriptionEn: text(formData, "descriptionEn", 5000) || null,
    price,
    exportPrice: optionalInt(formData.get("exportPrice")),
    resellerPrice: optionalInt(formData.get("resellerPrice")),
    weight,
    grossWeight: optionalInt(formData.get("grossWeight"), 1_000_000),
    category,
    imageUrl: imageUrl || null,
    whatsappText: text(formData, "whatsappText", 1000) || null,
    keywords: text(formData, "keywords", 500) || null,
    isActive: !paket && formData.get("isActive") === "true",
    showInPos: !paket && formData.get("showInPos") === "true",
    flavored: formData.get("flavored") === "true",
    sortOrder: Math.max(-100_000, Math.min(100_000, parseInt(String(formData.get("sortOrder") || "0"), 10) || 0)),
  };
}

async function uniqueSlug(base: string, excludeId?: string) {
  const slug = toSlug(base);
  const existing = await prisma.product.findUnique({ where: { slug } });
  if (!existing || existing.id === excludeId) return slug;
  return `${slug}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createProduct(formData: FormData) {
  const user = await requireTeam();
  const data = readProduct(formData);
  const slug = await uniqueSlug(data.nameEn);
  const product = await withCode(formData, data.category, undefined, (tx, code) => tx.product.create({ data: { slug, code, ...data } }));
  // HPP field is only rendered for the admin.
  if (user.role === "admin" && formData.has("costPrice")) await saveProductCost(product.id, formData.get("costPrice"));
  await logActivity("produk", "tambah produk", `${product.code} ${product.nameId} · harga ${product.price.toLocaleString("id-ID")}`, product.id, user);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function updateProduct(id: string, formData: FormData) {
  const user = await requireTeam();
  const before = await prisma.product.findUnique({ where: { id }, select: { price: true, exportPrice: true, resellerPrice: true, isActive: true, showInPos: true, category: true } });
  const data = readProduct(formData);
  if (before && before.category !== data.category) {
    // A paket satuan in a box's recipe must stay a paket (else the box would take sellable
    // stock); a product whose recipe holds paket satuan cannot become one (no paket in paket).
    if (before.category === PAKET_CATEGORY && (await prisma.productComponent.count({ where: { componentId: id } })))
      throw new Error("Paket satuan ini masih dipakai di resep box. Hapus dulu dari resep box itu (Produksi → Resep), baru ganti kategorinya.");
    if (data.category === PAKET_CATEGORY && (await prisma.productComponent.count({ where: { productId: id } })))
      throw new Error("Resep produk ini berisi paket satuan, jadi tidak bisa dijadikan paket satuan.");
  }
  const after = await withCode(formData, data.category, id, (tx, code) => tx.product.update({ where: { id }, data: { ...data, code } }));
  if (user.role === "admin" && formData.has("costPrice")) await saveProductCost(id, formData.get("costPrice"));
  const num = (n: number | null) => n?.toLocaleString("id-ID") ?? "kosong";
  const changes = [
    before && before.price !== after.price && `harga ${num(before.price)} → ${num(after.price)}`,
    before && before.exportPrice !== after.exportPrice && `harga ekspor ${num(before.exportPrice)} → ${num(after.exportPrice)}`,
    before && before.resellerPrice !== after.resellerPrice && `harga reseller ${num(before.resellerPrice)} → ${num(after.resellerPrice)}`,
    before && before.isActive !== after.isActive && (after.isActive ? "tampil di website" : "disembunyikan dari website"),
    before && before.showInPos !== after.showInPos && (after.showInPos ? "tampil di POS" : "dihapus dari POS"),
  ].filter(Boolean);
  await logActivity("produk", "ubah produk", `${after.nameId}${changes.length ? `: ${changes.join(", ")}` : ""}`, id, user);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
  redirect("/admin/products");
}

/** Admin only, and only when nothing is in stock: otherwise hide it (untick website / POS). */
export async function deleteProduct(id: string): Promise<string | void> {
  await requireAdmin();
  const product = await prisma.product.findUnique({ where: { id }, select: { stock: true, nameId: true } });
  if (!product) return;
  if (product.stock > 0)
    return `${product.nameId} masih punya stok ${product.stock} pcs. Habiskan atau koreksi lewat Stock Opname dulu, atau sembunyikan saja (hapus centang Website dan POS).`;
  const openPo = await prisma.productionOrder.count({ where: { productId: id, status: { in: ["baru", "dikerjakan"] } } });
  if (openPo) return `${product.nameId} masih punya ${openPo} PO yang belum selesai.`;
  const inBox = await prisma.productComponent.count({ where: { componentId: id } });
  if (inBox) return `${product.nameId} masih dipakai di resep ${inBox} produk lain. Hapus dulu dari resepnya (Produksi → Resep).`;
  const gone = await prisma.product.delete({ where: { id } });
  await logActivity("produk", "hapus produk", `${gone.nameId} (stok terakhir ${gone.stock})`, id);
  await prisma.productCost.deleteMany({ where: { productId: id } });
  await prisma.productMaterial.deleteMany({ where: { productId: id } });
  await prisma.productComponent.deleteMany({ where: { OR: [{ productId: id }, { componentId: id }] } });
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
}

