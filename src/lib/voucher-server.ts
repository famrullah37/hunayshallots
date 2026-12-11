// Server-only voucher lookup (reads the database). Not a server action: never callable from the browser.

import { prisma } from "@/lib/prisma";
import { toWibDate } from "@/lib/period";
import type { VoucherRule } from "@/lib/voucher";

export const normalizeCode = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "");

type VoucherRow = { code: string; type: string; value: number; minPurchase: number; maxDiscount: number | null };
export function toRule(v: VoucherRow): VoucherRule {
  return { code: v.code, type: v.type === "persen" ? "persen" : "nominal", value: v.value, minPurchase: v.minPurchase, maxDiscount: v.maxDiscount };
}

/**
 * Find a usable voucher by code: active, within its dates (WIB), quota left. Used by the POS
 * screen to preview and by the sale itself (which also counts the use, guarded on the quota).
 */
export async function findUsableVoucher(code: string): Promise<{ id: string; rule: VoucherRule } | { error: string }> {
  const c = normalizeCode(code);
  if (!c) return { error: "Isi kode voucher." };
  const v = await prisma.voucher.findFirst({ where: { code: c } });
  if (!v || !v.isActive) return { error: `Voucher ${c} tidak ada atau sudah tidak aktif.` };
  const today = toWibDate(new Date());
  if (v.startDate && today < v.startDate) return { error: `Voucher ${c} baru berlaku mulai ${v.startDate}.` };
  if (v.endDate && today > v.endDate) return { error: `Voucher ${c} sudah berakhir (${v.endDate}).` };
  if (v.quota !== null && v.used >= v.quota) return { error: `Kuota voucher ${c} sudah habis.` };
  return { id: v.id, rule: toRule(v) };
}

