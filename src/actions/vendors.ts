"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { decryptField, encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { toWibDate } from "@/lib/period";
import { phoneKey, vendorKey, isCashOnlyVendor } from "@/lib/vendor";
import { BANK_CHANGE_ACTION, bankChange, maskBank } from "@/lib/vendor-bank";

export type FormResult = { ok: boolean; message: string } | null;

export type VendorRow = {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  bankName: string | null;
  bankAccount: string | null;
  bankHolder: string | null;
  paymentTerms: string | null;
  address: string | null;
  supplies: string | null;
  note: string | null;
  isActive: boolean;
  purchases: number;
  total: number;
  lastDate: Date | null;
  items: string[];
  /** Purchases grouped per receipt (same day + same receipt note), newest first. */
  receipts: VendorReceipt[];
};

export type VendorReceipt = {
  date: string; // YYYY-MM-DD (WIB)
  ref: string | null; // "Nota 0123"
  /** Some lines were bought on credit (tempo): see the Hutang page for what is still owed. */
  tempo: boolean;
  lines: { item: string; category: string; quantity: number | null; unit: string | null; unitPrice: number | null; amount: number }[];
  total: number;
};

/** "Nota 0123 · upah 3 orang" → "Nota 0123" (the receipt part of a note). */
const receiptRef = (note: string | null) => note?.match(/Nota [^·]+/)?.[0].trim() ?? null;

/** Vendors with their purchase count, total and last purchase. Admin only (prices). */
export async function getVendors(): Promise<VendorRow[]> {
  await requirePermission("viewFinance");
  const [vendors, entries] = await Promise.all([
    prisma.vendor.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.cashEntry.findMany({
      where: { type: "out", OR: [{ vendorId: { not: null } }, { vendor: { not: null } }] },
      select: { vendorId: true, vendor: true, amount: true, date: true, item: true, category: true, quantity: true, unit: true, unitPrice: true, note: true, dueDate: true },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
  ]);
  const byName = new Map(vendors.map((v) => [v.name.toLowerCase(), v.id]));
  const stats = new Map<string, { total: number; lastDate: Date | null; items: Set<string>; receipts: Map<string, VendorReceipt> }>();
  for (const e of entries) {
    // Entries saved before the vendor list existed only carry the name.
    const id = e.vendorId ?? (e.vendor ? byName.get(e.vendor.toLowerCase()) : undefined);
    if (!id) continue;
    const s = stats.get(id) ?? { total: 0, lastDate: null, items: new Set<string>(), receipts: new Map<string, VendorReceipt>() };
    s.total += e.amount;
    // One receipt = the lines of the same day with the same receipt number (or none).
    const date = toWibDate(e.date);
    const ref = receiptRef(e.note);
    const key = `${date}|${ref ?? ""}|${e.dueDate ? "tempo" : ""}`;
    const r = s.receipts.get(key) ?? { date, ref, tempo: Boolean(e.dueDate), lines: [], total: 0 };
    const extra = e.note?.replace(/Nota [^·]+/, "").replace(/^\s*·\s*|\s*·\s*$/g, "").trim();
    r.lines.push({ item: e.item || extra || e.category, category: e.category, quantity: e.quantity, unit: e.unit, unitPrice: e.unitPrice, amount: e.amount });
    r.total += e.amount;
    s.receipts.set(key, r);
    if (!s.lastDate || e.date > s.lastDate) s.lastDate = e.date;
    if (e.item) s.items.add(e.item);
    stats.set(id, s);
  }
  return vendors.map((v) => {
    const s = stats.get(v.id);
    const receipts = [...(s?.receipts.values() ?? [])];
    return {
      ...v,
      // Stored encrypted.
      bankAccount: decryptField(v.bankAccount),
      bankHolder: decryptField(v.bankHolder),
      purchases: receipts.length,
      total: s?.total ?? 0,
      lastDate: s?.lastDate ?? null,
      items: [...(s?.items ?? [])],
      receipts: receipts.slice(0, 30),
    };
  });
}

/** Create, or update when formData has an id. Renaming also renames it on past purchases. */
export async function saveVendor(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("manageFinance");
  const id = String(formData.get("id") ?? "");
  const text = (k: string, max: number) => String(formData.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max) || null;
  const name = text("name", 100);
  if (!name) return { ok: false, message: "Isi nama usaha / vendornya." };
  const phone = text("phone", 30);
  const bankAccount = String(formData.get("bankAccount") ?? "").replace(/[\s.-]/g, "");
  // Vendors are paid by transfer (through the director), so bank details are required, except for
  // a vendor whose Syarat bayar is "Tunai" (always paid in cash, e.g. at the market).
  const hasBank = Boolean(text("bankName", 60) || bankAccount || text("bankHolder", 100));
  if ((hasBank || !isCashOnlyVendor(text("paymentTerms", 100))) && (!text("bankName", 60) || !bankAccount || !text("bankHolder", 100)))
    return {
      ok: false,
      message: hasBank
        ? "Lengkapi rekening vendor: bank, no. rekening dan atas nama."
        : "Isi rekening vendor: bank, no. rekening dan atas nama (wajib). Vendor yang selalu dibayar tunai: isi Syarat bayar \"Tunai\".",
    };
  if (bankAccount && !/^\d{4,30}$/.test(bankAccount)) return { ok: false, message: "No. rekening vendor hanya boleh berisi angka." };
  if (text("bankHolder", 100) === "(terenkripsi)")
    return { ok: false, message: "Data rekening tidak bisa dibaca dengan kunci enkripsi saat ini. Hubungi admin teknis sebelum mengubahnya." };
  if ((bankAccount || text("bankHolder", 100)) && !isEncryptionReady()) return { ok: false, message: "Kunci enkripsi data belum diatur di server (DATA_ENCRYPTION_KEY), jadi no. rekening belum bisa disimpan. Hubungi admin teknis." };
  // No double vendors: same name (case, dots, spaces ignored) or the same phone number.
  const others = await prisma.vendor.findMany({ where: id ? { NOT: { id } } : {}, select: { name: true, phone: true } });
  const sameName = others.find((o) => vendorKey(o.name) === vendorKey(name));
  if (sameName) return { ok: false, message: `Vendor "${sameName.name}" sudah ada. Pakai yang itu, atau bedakan namanya.` };
  const sameHp = phone && phoneKey(phone).length >= 8 ? others.find((o) => phoneKey(o.phone) === phoneKey(phone)) : undefined;
  if (sameHp) return { ok: false, message: `No. HP ${phone} sudah dipakai vendor "${sameHp.name}".` };
  const data = {
    name,
    contactPerson: text("contactPerson", 100),
    phone,
    address: text("address", 200),
    supplies: text("supplies", 200),
    bankName: text("bankName", 60),
    bankAccount: encryptField(bankAccount || null),
    bankHolder: encryptField(text("bankHolder", 100)),
    paymentTerms: text("paymentTerms", 100),
    note: text("note", 300),
  };
  const bank = { bankName: data.bankName, bankAccount: bankAccount || null, bankHolder: text("bankHolder", 100) };
  let bankChanged: string | null = null;
  if (id) {
    const found = await prisma.$transaction(async (tx) => {
      const before = await tx.vendor.findUnique({ where: { id } });
      if (!before) return false;
      await tx.vendor.update({ where: { id }, data });
      await tx.cashEntry.updateMany({ where: { vendorId: id }, data: { vendor: name } });
      bankChanged = bankChange({ bankName: before.bankName, bankAccount: decryptField(before.bankAccount), bankHolder: decryptField(before.bankHolder) }, bank);
      // Written here rather than with logActivity (which never fails): a bank account cannot
      // change without its trace, which is also what warns the director on a transfer request.
      if (bankChanged)
        await tx.activityLog.create({
          data: {
            userId: user.id,
            userName: user.name,
            role: user.role,
            module: "vendor",
            action: BANK_CHANGE_ACTION,
            detail: `Vendor ${name}${before.name !== name ? ` (sebelumnya ${before.name})` : ""}: ${bankChanged}`.slice(0, 500),
            refId: id,
          },
        });
      return true;
    });
    if (!found) return { ok: false, message: "Vendor tidak ditemukan. Muat ulang halaman." };
  } else {
    await prisma.vendor.create({ data });
  }
  revalidatePath("/admin/cash/vendor");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/pengajuan");
  await logActivity("vendor", id ? "ubah" : "tambah", `Vendor ${name}${id ? "" : ` · ${maskBank(bank)}`}`, id || null, user);
  return {
    ok: true,
    message: id
      ? `Tersimpan: ${name}${bankChanged ? `. Rekening berubah (${bankChanged}): Direktur melihat peringatannya di pengajuan transfer.` : ""}`
      : `Vendor ditambahkan: ${name}`,
  };
}

export async function setVendorActive(id: string, isActive: boolean) {
  await requirePermission("manageFinance");
  await prisma.vendor.updateMany({ where: { id }, data: { isActive } });
  await logActivity("vendor", isActive ? "aktifkan" : "nonaktifkan", `Vendor ${(await prisma.vendor.findUnique({ where: { id }, select: { name: true } }))?.name ?? id}`, id);
  revalidatePath("/admin/cash/vendor");
  revalidatePath("/admin/cash");
}
