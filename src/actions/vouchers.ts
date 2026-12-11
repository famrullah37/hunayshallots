"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { isDate } from "@/lib/period";
import { findUsableVoucher, normalizeCode, toRule } from "@/lib/voucher-server";
import { voucherDiscount, voucherLabel, type VoucherRule } from "@/lib/voucher";

export type FormResult = { ok: boolean; message: string } | null;

const whole = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").replace(/\D/g, "");
  return s ? Number(s) : null;
};

export async function getVouchers() {
  await requireAdmin();
  return prisma.voucher.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] });
}

/** Create a voucher (admin). The code must be new; it cannot be changed afterwards. */
export async function saveVoucher(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const code = normalizeCode(formData.get("code"));
  const type = String(formData.get("type") ?? "");
  const value = whole(formData.get("value"));
  const minPurchase = whole(formData.get("minPurchase")) ?? 0;
  const maxDiscount = whole(formData.get("maxDiscount"));
  const quota = whole(formData.get("quota"));
  const startDate = String(formData.get("startDate") ?? "") || null;
  const endDate = String(formData.get("endDate") ?? "") || null;
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;

  if (!/^[A-Z0-9-]{3,20}$/.test(code)) return { ok: false, message: "Kode 3–20 karakter: huruf, angka, tanda minus." };
  if (type !== "persen" && type !== "nominal") return { ok: false, message: "Pilih jenis voucher." };
  if (!value || (type === "persen" ? value > 100 : value > 100_000_000))
    return { ok: false, message: type === "persen" ? "Persen diisi 1–100." : "Isi nilai potongan." };
  if (minPurchase > 1_000_000_000 || (maxDiscount ?? 0) > 100_000_000) return { ok: false, message: "Angka terlalu besar." };
  if (quota !== null && (quota < 1 || quota > 1_000_000)) return { ok: false, message: "Kuota minimal 1 (kosongkan = tanpa batas)." };
  if ((startDate && !isDate(startDate)) || (endDate && !isDate(endDate))) return { ok: false, message: "Tanggal tidak valid." };
  if (startDate && endDate && endDate < startDate) return { ok: false, message: "Tanggal selesai sebelum tanggal mulai." };
  if (await prisma.voucher.findFirst({ where: { code }, select: { id: true } }))
    return { ok: false, message: `Kode ${code} sudah dipakai voucher lain.` };

  const v = await prisma.voucher.create({
    data: {
      code,
      type,
      value,
      minPurchase,
      maxDiscount: type === "persen" ? maxDiscount : null,
      quota,
      startDate,
      endDate,
      note,
      createdBy: user.name,
    },
  });
  revalidatePath("/admin/voucher");
  await logActivity("voucher", "tambah voucher", `${code}: ${voucherLabel(toRule(v))}`, v.id, user);
  return { ok: true, message: `Voucher ${code} dibuat: ${voucherLabel(toRule(v))}.` };
}

export async function setVoucherActive(id: string, isActive: boolean) {
  const user = await requireAdmin();
  const v = await prisma.voucher.update({ where: { id }, data: { isActive } });
  revalidatePath("/admin/voucher");
  await logActivity("voucher", isActive ? "aktifkan voucher" : "nonaktifkan voucher", v.code, id, user);
}

/** POS: check a code before paying. The discount itself is computed again when the sale is saved. */
export async function checkVoucher(code: string, subtotal: number): Promise<{ ok: true; rule: VoucherRule; label: string } | { ok: false; error: string }> {
  await requirePermission("recordManualOrders");
  const found = await findUsableVoucher(code);
  if ("error" in found) return { ok: false, error: found.error };
  if (voucherDiscount(found.rule, Math.max(0, Math.round(subtotal) || 0)) === 0 && found.rule.minPurchase > 0)
    return { ok: false, error: `Belanja minimal Rp ${found.rule.minPurchase.toLocaleString("id-ID")} untuk voucher ${found.rule.code}.` };
  return { ok: true, rule: found.rule, label: voucherLabel(found.rule) };
}
