"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";

export type FormResult = { ok: boolean; message: string } | null;

export type VendorRow = {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  supplies: string | null;
  note: string | null;
  isActive: boolean;
  purchases: number;
  total: number;
  lastDate: Date | null;
  items: string[];
};

/** Vendors with their purchase count, total and last purchase. Admin only (prices). */
export async function getVendors(): Promise<VendorRow[]> {
  await requireAdmin();
  const [vendors, entries] = await Promise.all([
    prisma.vendor.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.cashEntry.findMany({
      where: { type: "out", OR: [{ vendorId: { not: null } }, { vendor: { not: null } }] },
      select: { vendorId: true, vendor: true, amount: true, date: true, item: true },
    }),
  ]);
  const byName = new Map(vendors.map((v) => [v.name.toLowerCase(), v.id]));
  const stats = new Map<string, { purchases: number; total: number; lastDate: Date | null; items: Set<string> }>();
  for (const e of entries) {
    // Entries saved before the vendor list existed only carry the name.
    const id = e.vendorId ?? (e.vendor ? byName.get(e.vendor.toLowerCase()) : undefined);
    if (!id) continue;
    const s = stats.get(id) ?? { purchases: 0, total: 0, lastDate: null, items: new Set<string>() };
    s.purchases++;
    s.total += e.amount;
    if (!s.lastDate || e.date > s.lastDate) s.lastDate = e.date;
    if (e.item) s.items.add(e.item);
    stats.set(id, s);
  }
  return vendors.map((v) => {
    const s = stats.get(v.id);
    return { ...v, purchases: s?.purchases ?? 0, total: s?.total ?? 0, lastDate: s?.lastDate ?? null, items: [...(s?.items ?? [])] };
  });
}

/** Create, or update when formData has an id. Renaming also renames it on past purchases. */
export async function saveVendor(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const text = (k: string, max: number) => String(formData.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max) || null;
  const name = text("name", 100);
  if (!name) return { ok: false, message: "Isi nama vendornya." };
  const same = await prisma.vendor.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) },
    select: { id: true },
  });
  if (same) return { ok: false, message: `Vendor "${name}" sudah ada.` };
  const data = { name, phone: text("phone", 30), address: text("address", 200), supplies: text("supplies", 200), note: text("note", 300) };
  if (id) {
    await prisma.$transaction([
      prisma.vendor.updateMany({ where: { id }, data }),
      prisma.cashEntry.updateMany({ where: { vendorId: id }, data: { vendor: name } }),
    ]);
  } else {
    await prisma.vendor.create({ data });
  }
  revalidatePath("/admin/cash/vendor");
  revalidatePath("/admin/cash");
  await logActivity("vendor", id ? "ubah" : "tambah", `Vendor ${name}`, id || null);
  return { ok: true, message: id ? `Tersimpan: ${name}` : `Vendor ditambahkan: ${name}` };
}

export async function setVendorActive(id: string, isActive: boolean) {
  await requireAdmin();
  await prisma.vendor.updateMany({ where: { id }, data: { isActive } });
  await logActivity("vendor", isActive ? "aktifkan" : "nonaktifkan", `Vendor ${(await prisma.vendor.findUnique({ where: { id }, select: { name: true } }))?.name ?? id}`, id);
  revalidatePath("/admin/cash/vendor");
  revalidatePath("/admin/cash");
}
