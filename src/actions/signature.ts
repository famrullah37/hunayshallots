"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { SIGNATURE_KEYS, isImageDataUrl } from "@/lib/signature";
import { DOC_PHONE_KEY } from "@/lib/doc-contact";
import { COMPANY_KEYS } from "@/lib/company-profile";

type FormResult = { ok: boolean; message: string } | null;

/** Clear marker sent by the pad's "Hapus" button; an empty value keeps what is saved. */
const CLEAR = "__clear";

/** Save the signature, stamp, signer name and title (admin). */
export async function saveSignature(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const changes: string[] = [];
  const ops = [];
  for (const [field, key, label] of [
    ["image", SIGNATURE_KEYS.image, "tanda tangan"],
    ["stamp", SIGNATURE_KEYS.stamp, "cap"],
    ["logo", COMPANY_KEYS.logo, "logo CV"],
  ] as const) {
    const value = String(formData.get(field) ?? "");
    if (value === CLEAR) {
      ops.push(prisma.siteSettings.deleteMany({ where: { key } }));
      changes.push(`hapus ${label}`);
    } else if (value) {
      if (!isImageDataUrl(value)) return { ok: false, message: `Gambar ${label} tidak valid atau terlalu besar (maks. ±300 KB, PNG/JPG/WebP).` };
      ops.push(prisma.siteSettings.upsert({ where: { key }, update: { value }, create: { key, value } }));
      changes.push(`ganti ${label}`);
    }
  }
  for (const [field, key] of [
    ["name", SIGNATURE_KEYS.name],
    ["title", SIGNATURE_KEYS.title],
  ] as const) {
    const value = String(formData.get(field) ?? "").trim().slice(0, 80);
    ops.push(value ? prisma.siteSettings.upsert({ where: { key }, update: { value }, create: { key, value } }) : prisma.siteSettings.deleteMany({ where: { key } }));
  }
  const brands = String(formData.get("brands") ?? "").trim().slice(0, 120);
  ops.push(prisma.siteSettings.upsert({ where: { key: COMPANY_KEYS.brands }, update: { value: brands }, create: { key: COMPANY_KEYS.brands, value: brands } }));
  const stampAuto = formData.get("stampAuto") === "1" ? "1" : "0";
  ops.push(prisma.siteSettings.upsert({ where: { key: COMPANY_KEYS.stampAuto }, update: { value: stampAuto }, create: { key: COMPANY_KEYS.stampAuto, value: stampAuto } }));
  await prisma.$transaction(ops);
  revalidatePath("/admin/settings");
  revalidatePath("/admin/invoice");
  revalidatePath("/admin/quotation");
  const name = String(formData.get("name") ?? "").trim();
  await logActivity("sistem", "ubah tanda tangan", [name && `penanda tangan ${name}`, ...changes].filter(Boolean).join(", ") || "nama / jabatan", null, user);
  return { ok: true, message: "Tanda tangan tersimpan." };
}

/** Admin phone in the letterhead of invoices and quotations (empty = business number). */
export async function saveDocPhone(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const phone = String(formData.get("phone") ?? "").trim().slice(0, 30);
  if (phone && !/^\+?[\d\s-]{8,20}$/.test(phone)) return { ok: false, message: "No. HP tidak valid (angka, spasi, tanda -, boleh diawali +)." };
  if (phone) await prisma.siteSettings.upsert({ where: { key: DOC_PHONE_KEY }, update: { value: phone }, create: { key: DOC_PHONE_KEY, value: phone } });
  else await prisma.siteSettings.deleteMany({ where: { key: DOC_PHONE_KEY } });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/invoice");
  revalidatePath("/admin/quotation");
  await logActivity("sistem", "ubah no. HP dokumen", phone || "kembali ke no. usaha", null, user);
  return { ok: true, message: phone ? `No. HP di invoice & quotation: ${phone}.` : "No. HP dokumen kembali ke nomor usaha." };
}
