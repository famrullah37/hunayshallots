"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";

/** Set a product's stock to the counted amount (e.g. after a stock take or new production). */
export async function setStock(productId: string, formData: FormData) {
  await requirePermission("editStock");
  const stock = Math.round(Number(formData.get("stock")));
  if (!Number.isFinite(stock) || stock < 0 || stock > 10_000_000) return;
  await prisma.product.updateMany({ where: { id: productId }, data: { stock } });
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}
