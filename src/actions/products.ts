"use server";

import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeam } from "@/actions/auth";
import { saveProductCost } from "@/actions/costs";

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/** Empty field → null (export price falls back to the retail price). */
function optionalInt(value: FormDataEntryValue | null) {
  const n = parseInt(String(value ?? ""), 10);
  return Number.isNaN(n) ? null : n;
}

async function uniqueSlug(base: string, excludeId?: string) {
  const slug = toSlug(base);
  const existing = await prisma.product.findUnique({ where: { slug } });
  if (!existing || existing.id === excludeId) return slug;
  return `${slug}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createProduct(formData: FormData) {
  const user = await requireTeam();
  const nameEn = formData.get("nameEn") as string;
  const slug = await uniqueSlug(nameEn);
  const product = await prisma.product.create({
    data: {
      slug,
      nameId: formData.get("nameId") as string,
      nameEn,
      descriptionId: (formData.get("descriptionId") as string) || null,
      descriptionEn: (formData.get("descriptionEn") as string) || null,
      price: parseInt(formData.get("price") as string, 10),
      exportPrice: optionalInt(formData.get("exportPrice")),
      weight: parseInt((formData.get("weight") as string) || "0", 10),
      grossWeight: optionalInt(formData.get("grossWeight")),
      category: formData.get("category") as string,
      imageUrl: (formData.get("imageUrl") as string) || null,
      whatsappText: (formData.get("whatsappText") as string) || null,
      keywords: (formData.get("keywords") as string) || null,
      isActive: formData.get("isActive") === "true",
      showInPos: formData.get("showInPos") === "true",
      sortOrder: parseInt((formData.get("sortOrder") as string) || "0", 10),
    },
  });
  // HPP field is only rendered for the admin.
  if (user.role === "admin" && formData.has("costPrice")) await saveProductCost(product.id, formData.get("costPrice"));
  await logActivity("produk", "tambah produk", `${product.nameId} · harga ${product.price.toLocaleString("id-ID")}`, product.id, user);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function updateProduct(id: string, formData: FormData) {
  const user = await requireTeam();
  const before = await prisma.product.findUnique({ where: { id }, select: { price: true, isActive: true, showInPos: true } });
  const after = await prisma.product.update({
    where: { id },
    data: {
      nameId: formData.get("nameId") as string,
      nameEn: formData.get("nameEn") as string,
      descriptionId: (formData.get("descriptionId") as string) || null,
      descriptionEn: (formData.get("descriptionEn") as string) || null,
      price: parseInt(formData.get("price") as string, 10),
      exportPrice: optionalInt(formData.get("exportPrice")),
      weight: parseInt((formData.get("weight") as string) || "0", 10),
      grossWeight: optionalInt(formData.get("grossWeight")),
      category: formData.get("category") as string,
      imageUrl: (formData.get("imageUrl") as string) || null,
      whatsappText: (formData.get("whatsappText") as string) || null,
      keywords: (formData.get("keywords") as string) || null,
      isActive: formData.get("isActive") === "true",
      showInPos: formData.get("showInPos") === "true",
      sortOrder: parseInt((formData.get("sortOrder") as string) || "0", 10),
    },
  });
  if (user.role === "admin" && formData.has("costPrice")) await saveProductCost(id, formData.get("costPrice"));
  const changes = [
    before && before.price !== after.price && `harga ${before.price.toLocaleString("id-ID")} → ${after.price.toLocaleString("id-ID")}`,
    before && before.isActive !== after.isActive && (after.isActive ? "tampil di website" : "disembunyikan dari website"),
    before && before.showInPos !== after.showInPos && (after.showInPos ? "tampil di POS" : "dihapus dari POS"),
  ].filter(Boolean);
  await logActivity("produk", "ubah produk", `${after.nameId}${changes.length ? `: ${changes.join(", ")}` : ""}`, id, user);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
  redirect("/admin/products");
}

export async function deleteProduct(id: string) {
  await requireTeam();
  const gone = await prisma.product.delete({ where: { id } });
  await logActivity("produk", "hapus produk", `${gone.nameId} (stok terakhir ${gone.stock})`, id);
  await prisma.productCost.deleteMany({ where: { productId: id } });
  await prisma.productMaterial.deleteMany({ where: { productId: id } });
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/products");
}

export async function getProducts(activeOnly = false) {
  return prisma.product.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getProductBySlug(slug: string) {
  return prisma.product.findUnique({ where: { slug } });
}
