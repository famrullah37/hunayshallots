"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";

/** HPP per piece by product id. Admin only: cost prices are not shown to the team. */
export async function getProductCosts(): Promise<Map<string, number>> {
  await requirePermission("viewFinance");
  const rows = await prisma.productCost.findMany();
  return new Map(rows.map((r) => [r.productId, r.costPrice]));
}

/** Empty field = no HPP yet (the row is removed, so reports can warn about it). */
export async function saveProductCost(productId: string, value: FormDataEntryValue | null) {
  await requireAdmin();
  const n = Math.round(Number(String(value ?? "").trim() || NaN));
  const before = (await prisma.productCost.findUnique({ where: { productId } }))?.costPrice ?? null;
  let after: number | null = null;
  if (!Number.isFinite(n) || n < 0) {
    await prisma.productCost.deleteMany({ where: { productId } });
  } else {
    const costPrice = Math.min(n, 1_000_000_000);
    after = costPrice;
    await prisma.productCost.upsert({ where: { productId }, update: { costPrice }, create: { productId, costPrice } });
  }
  if (before !== after) {
    const name = (await prisma.product.findUnique({ where: { id: productId }, select: { nameId: true } }))?.nameId ?? productId;
    const rp = (v: number | null) => (v === null ? "kosong" : `Rp ${v.toLocaleString("id-ID")}`);
    await logActivity("produk", "ubah HPP", `${name}: ${rp(before)} → ${rp(after)}`, productId);
  }
  revalidatePath("/admin/finance");
  revalidatePath("/admin/reports");
}

// Typical share TikTok Shop / Shopee keep per order (admin + service fee etc.), in percent.
// Only used to pre-fill the "Potongan marketplace" field; the actual amount is typed per order.
export type FeeRates = { tiktok: number; shopee: number };
const FEE_KEYS = { tiktok: "fee_percent_tiktok", shopee: "fee_percent_shopee" } as const;

export async function getPlatformFeeRates(): Promise<FeeRates> {
  await requirePermission("recordManualOrders");
  const rows = await prisma.siteSettings
    .findMany({ where: { key: { in: Object.values(FEE_KEYS) } } })
    .catch(() => []);
  const read = (key: string) => {
    const n = parseFloat(rows.find((r) => r.key === key)?.value ?? "");
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 0;
  };
  return { tiktok: read(FEE_KEYS.tiktok), shopee: read(FEE_KEYS.shopee) };
}

export async function updatePlatformFeeRates(formData: FormData) {
  await requireAdmin();
  for (const [channel, key] of Object.entries(FEE_KEYS)) {
    const n = parseFloat(String(formData.get(channel) ?? "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 100) continue;
    await prisma.siteSettings.upsert({ where: { key }, update: { value: String(n) }, create: { key, value: String(n) } });
  }
  revalidatePath("/admin/settings");
  revalidatePath("/admin/orders/new");
}
