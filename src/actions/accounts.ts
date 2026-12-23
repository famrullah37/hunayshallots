"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { decryptField, encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { prisma } from "@/lib/prisma";
import { looksLikeRequestNote, requestNumberOf } from "@/lib/cash";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { ROUTES, isAccountType, parseQris, routeSettingKey } from "@/lib/accounts";
import { getAccountDefaults } from "@/lib/accounts-server";
import { formatIDR } from "@/lib/currency";
import { isDate, startOf, toWibDate } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;

function refresh() {
  revalidatePath("/admin/cash");
  revalidatePath("/admin/cash/akun");
  revalidatePath("/admin/pos");
}

/** Active accounts first, in the admin's order. Everyone who reads the books may list them. */
export async function getAccounts() {
  await requirePermission("viewFinance");
  const rows = await prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }] });
  // Account numbers and holder names are stored encrypted.
  return rows.map((a) => ({ ...a, accountNumber: decryptField(a.accountNumber), holderName: decryptField(a.holderName) }));
}

export async function getDefaults() {
  await requirePermission("viewFinance");
  return getAccountDefaults();
}

/** Create, or update when formData has an id. */
export async function saveAccount(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const text = (k: string, max: number) => String(formData.get(k) ?? "").trim().slice(0, max) || null;
  const name = text("name", 80);
  const type = String(formData.get("type") ?? "");

  if (!name) return { ok: false, message: "Isi nama akunnya, mis. Kas Toko atau BCA Usaha." };
  if (!isAccountType(type)) return { ok: false, message: "Pilih jenis akunnya." };
  // Account / e-wallet numbers are digits only (spaces and dashes typed by habit are dropped).
  const accountNumberRaw = String(formData.get("accountNumber") ?? "").replace(/[\s.-]/g, "");
  if (type !== "tunai" && accountNumberRaw && !/^\d{4,30}$/.test(accountNumberRaw))
    return { ok: false, message: "No. rekening / akun hanya boleh berisi angka." };
  if (text("holderName", 80) === "(terenkripsi)")
    return { ok: false, message: "Data rekening tidak bisa dibaca dengan kunci enkripsi saat ini. Hubungi admin teknis sebelum mengubahnya." };
  if (type !== "tunai" && (accountNumberRaw || text("holderName", 80)) && !isEncryptionReady()) return { ok: false, message: "Kunci enkripsi data belum diatur di server (DATA_ENCRYPTION_KEY), jadi no. rekening belum bisa disimpan. Hubungi admin teknis." };
  const data = {
    name,
    type,
    bankName: type === "tunai" ? null : text("bankName", 60),
    accountNumber: type === "tunai" ? null : encryptField(accountNumberRaw || null),
    holderName: type === "tunai" ? null : encryptField(text("holderName", 80)),
    // QRIS is set in its own section; a cash drawer account never keeps one.
    ...(type === "tunai" ? { qrisPayload: null } : {}),
    sortOrder: Math.round(Number(formData.get("sortOrder")) || 0),
    showOnInvoice: type !== "tunai" && formData.get("showOnInvoice") === "1",
  };
  if (id) await prisma.account.updateMany({ where: { id }, data });
  else await prisma.account.create({ data });
  refresh();
  await logActivity("akun", id ? "ubah" : "tambah", `Akun ${name} (${type})`, id || null);
  return { ok: true, message: id ? `Tersimpan: ${name}` : `Akun ditambahkan: ${name}` };
}

/** Set (or remove, when empty) the QRIS of a bank / e-wallet account; the POS shows it. */
export async function saveAccountQris(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = String(formData.get("accountId") ?? "");
  const qris = String(formData.get("qrisPayload") ?? "").replace(/\s+/g, "");
  const account = await prisma.account.findUnique({ where: { id } });
  if (!account) return { ok: false, message: "Pilih rekening / e-wallet penerima QRIS." };
  if (account.type === "tunai") return { ok: false, message: "QRIS tidak bisa dipasang di kas tunai: uangnya masuk ke rekening / e-wallet." };
  if (qris) {
    const check = parseQris(qris);
    if (!check.ok) return { ok: false, message: `QRIS tidak valid: ${check.error}` };
  }
  // QRIS money lands in this account, so POS sales paid by QRIS are booked here too.
  const key = routeSettingKey("qris");
  await prisma.$transaction([
    prisma.account.update({ where: { id }, data: { qrisPayload: qris || null } }),
    ...(qris ? [prisma.siteSettings.upsert({ where: { key }, update: { value: id }, create: { key, value: id } })] : []),
  ]);
  refresh();
  await logActivity("akun", qris ? "pasang QRIS" : "hapus QRIS", `Akun ${account.name}`, id);
  return {
    ok: true,
    message: qris
      ? `QRIS dipasang di ${account.name}. Pembayaran QRIS di POS masuk ke ${account.name}.`
      : `QRIS ${account.name} dihapus.`,
  };
}

export async function removeAccountQris(id: string) {
  await requireAdmin();
  const account = await prisma.account.update({ where: { id }, data: { qrisPayload: null } });
  refresh();
  await logActivity("akun", "hapus QRIS", `Akun ${account.name}`, id);
}

export async function setAccountActive(id: string, isActive: boolean) {
  await requireAdmin();
  await prisma.account.updateMany({ where: { id }, data: { isActive } });
  refresh();
  await logActivity("akun", isActive ? "aktifkan" : "nonaktifkan", `Akun ${(await prisma.account.findUnique({ where: { id }, select: { name: true } }))?.name ?? id}`, id);
}

/** Which account each payment route lands in. Empty = not set. */
export async function saveDefaults(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const ids = new Set((await prisma.account.findMany({ select: { id: true } })).map((a) => a.id));
  await prisma.$transaction(
    ROUTES.map((r) => {
      const key = routeSettingKey(r.value);
      const v = String(formData.get(r.value) ?? "");
      return v && ids.has(v)
        ? prisma.siteSettings.upsert({ where: { key }, update: { value: v }, create: { key, value: v } })
        : prisma.siteSettings.deleteMany({ where: { key } });
    }),
  );
  refresh();
  await logActivity("akun", "ubah", "Akun tujuan per jalur pembayaran");
  return { ok: true, message: "Pengaturan akun tersimpan." };
}

/** Move money between accounts (deposit, ATM withdrawal, bank to bank). */
export async function addTransfer(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("manageFinance");
  const fromId = String(formData.get("fromId") ?? "");
  const toId = String(formData.get("toId") ?? "");
  const amount = Number(String(formData.get("amount") ?? "").replace(/\D/g, ""));
  const date = String(formData.get("date") ?? "");
  if (!fromId || !toId || fromId === toId) return { ok: false, message: "Pilih akun asal dan akun tujuan yang berbeda." };
  if ((await prisma.account.count({ where: { id: { in: [fromId, toId] } } })) !== 2) return { ok: false, message: "Akun tidak ditemukan." };
  if (!Number.isFinite(amount) || amount <= 0 || amount > 2_000_000_000) return { ok: false, message: "Isi jumlah uangnya." };
  if (!isDate(date) || date > toWibDate(new Date())) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  if (looksLikeRequestNote(note)) return { ok: false, message: "Catatan tidak boleh berisi \"Kas harian PJ-…\": itu tanda pengajuan Direktur." };
  // Money out of a bank / e-wallet goes through the director; only the admin records a move from one
  // (ATM withdrawal, bank to bank), so it cannot be used to skip the approval.
  const from = await prisma.account.findUnique({ where: { id: fromId }, select: { type: true } });
  if (from?.type !== "tunai" && user.role !== "admin")
    return { ok: false, message: "Pindah dana dari rekening bank / e-wallet hanya oleh admin. Kebutuhan uang tunai: ajukan Kas harian ke Direktur." };
  await prisma.accountTransfer.create({
    data: {
      fromId,
      toId,
      amount,
      date: startOf(date),
      note,
      createdBy: user.name,
    },
  });
  refresh();
  await logActivity("kas", "pindah dana", `${formatIDR(amount)} antar akun, tanggal ${date}`, null, user);
  return { ok: true, message: `Pindah dana ${formatIDR(amount)} tersimpan.` };
}

export async function deleteTransfer(id: string): Promise<string | void> {
  const user = await requirePermission("manageFinance");
  const t = await prisma.accountTransfer.findUnique({ where: { id } });
  // Daily cash handed over by the director (payment request): only the admin may undo it.
  if (requestNumberOf(t?.note) && user.role !== "admin")
    return "Ini kas harian yang diserahkan Direktur (pengajuan). Hanya admin yang bisa menghapusnya.";
  await prisma.accountTransfer.deleteMany({ where: { id } });
  refresh();
  if (t) await logActivity("kas", "hapus pindah dana", `${formatIDR(t.amount)} tanggal ${toWibDate(t.date)}`, id);
}
