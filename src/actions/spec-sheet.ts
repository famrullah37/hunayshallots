"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { SPEC_LIMITS, SPEC_SHEET_KEY } from "@/lib/spec-sheet";

type FormResult = { ok: boolean; message: string } | null;

const field = (formData: FormData, key: keyof typeof SPEC_LIMITS) =>
  String(formData.get(key) ?? "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, SPEC_LIMITS[key]);

/** Save the spec sheet text (admin). The public page /spec-sheet shows it at once. */
export async function saveSpecSheet(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const value = { title: field(formData, "title"), subtitle: field(formData, "subtitle"), body: field(formData, "body"), footer: field(formData, "footer") };
  if (!value.title) return { ok: false, message: "Isi judulnya." };
  if (!value.body) return { ok: false, message: "Isi spesifikasinya." };
  await prisma.siteSettings.upsert({ where: { key: SPEC_SHEET_KEY }, update: { value: JSON.stringify(value) }, create: { key: SPEC_SHEET_KEY, value: JSON.stringify(value) } });
  await logActivity("sistem", "ubah spec sheet", value.title, null, user);
  revalidatePath("/spec-sheet");
  revalidatePath("/admin/settings/spec-sheet");
  return { ok: true, message: "Spec sheet tersimpan." };
}

/** Back to the built-in text (company facts, contact and certificates as on the website). */
export async function resetSpecSheet() {
  const user = await requireAdmin();
  await prisma.siteSettings.deleteMany({ where: { key: SPEC_SHEET_KEY } });
  await logActivity("sistem", "spec sheet ke bawaan", "", null, user);
  revalidatePath("/spec-sheet");
  revalidatePath("/admin/settings/spec-sheet");
}
