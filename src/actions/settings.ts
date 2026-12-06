"use server";

import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/actions/auth";
import { DEFAULT_USD_RATE } from "@/lib/currency";

/** Current rate and when it was last changed (null = never saved, using the default). */
export async function getUsdRate(): Promise<{ rate: number; updatedAt: Date | null }> {
  await requireAdmin();
  try {
    const setting = await prisma.siteSettings.findUnique({ where: { key: "usd_rate" } });
    const rate = setting ? parseFloat(setting.value) : NaN;
    return rate > 0 ? { rate, updatedAt: setting!.updatedAt } : { rate: DEFAULT_USD_RATE, updatedAt: null };
  } catch {
    return { rate: DEFAULT_USD_RATE, updatedAt: null };
  }
}

export async function updateUsdRate(formData: FormData) {
  await requireAdmin();
  const rate = parseFloat((formData.get("usd_rate") as string) || "");
  // An empty or mistyped field used to silently reset the rate to the default; ignore it instead.
  if (!Number.isFinite(rate) || rate < 1000 || rate > 100_000) return;
  await prisma.siteSettings.upsert({
    where: { key: "usd_rate" },
    update: { value: String(rate) },
    create: { key: "usd_rate", value: String(rate) },
  });
  await logActivity("sistem", "ubah", `Kurs USD → Rp ${rate.toLocaleString("id-ID")}`);
  revalidatePath("/admin/settings");
}
