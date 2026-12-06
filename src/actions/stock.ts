"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";

/** Set a product's stock to the counted amount (e.g. after a stock take or new production). */
export async function setStock(productId: string, formData: FormData) {
  await requirePermission("editStock");
  const stock = Math.round(Number(formData.get("stock")));
  if (!Number.isFinite(stock) || stock < 0 || stock > 10_000_000) return;
  const before = await prisma.product.findUnique({ where: { id: productId }, select: { nameId: true, stock: true } });
  await prisma.product.updateMany({ where: { id: productId }, data: { stock } });
  if (before && before.stock !== stock) await logActivity("stok", "ubah stok produk", `${before.nameId}: ${before.stock} → ${stock} pcs`, productId);
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}
