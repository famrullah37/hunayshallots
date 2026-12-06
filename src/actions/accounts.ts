"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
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

/** Active accounts first, in the admin's order. Any role that records cash may list them. */
export async function getAccounts() {
  await requirePermission("recordCash");
  return prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }] });
}

export async function getDefaults() {
  await requirePermission("recordCash");
  return getAccountDefaults();
}

/** Create, or update when formData has an id. */
export async function saveAccount(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const text = (k: string, max: number) => String(formData.get(k) ?? "").trim().slice(0, max) || null;
  const name = text("name", 80);
  const type = String(formData.get("type") ?? "");
  // Cash drawer accounts have no bank details or QRIS (QRIS money goes to a bank / e-wallet).
  const qris = type === "tunai" ? "" : String(formData.get("qrisPayload") ?? "").replace(/\s+/g, "");
  if (!name) return { ok: false, message: "Isi nama akunnya, mis. Kas Toko atau BCA Usaha." };
  if (!isAccountType(type)) return { ok: false, message: "Pilih jenis akunnya." };
  if (qris) {
    const check = parseQris(qris);
    if (!check.ok) return { ok: false, message: `QRIS tidak valid: ${check.error}` };
  }
  const data = {
    name,
    type,
    bankName: type === "tunai" ? null : text("bankName", 60),
    accountNumber: type === "tunai" ? null : text("accountNumber", 40),
    holderName: type === "tunai" ? null : text("holderName", 80),
    qrisPayload: qris || null,
    sortOrder: Math.round(Number(formData.get("sortOrder")) || 0),
  };
  if (id) await prisma.account.updateMany({ where: { id }, data });
  else await prisma.account.create({ data });
  refresh();
  await logActivity("akun", id ? "ubah" : "tambah", `Akun ${name} (${type})`, id || null);
  return { ok: true, message: id ? `Tersimpan: ${name}` : `Akun ditambahkan: ${name}` };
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
  const user = await requireAdmin();
  const fromId = String(formData.get("fromId") ?? "");
  const toId = String(formData.get("toId") ?? "");
  const amount = Number(String(formData.get("amount") ?? "").replace(/\D/g, ""));
  const date = String(formData.get("date") ?? "");
  if (!fromId || !toId || fromId === toId) return { ok: false, message: "Pilih akun asal dan akun tujuan yang berbeda." };
  if ((await prisma.account.count({ where: { id: { in: [fromId, toId] } } })) !== 2) return { ok: false, message: "Akun tidak ditemukan." };
  if (!Number.isFinite(amount) || amount <= 0 || amount > 2_000_000_000) return { ok: false, message: "Isi jumlah uangnya." };
  if (!isDate(date) || date > toWibDate(new Date())) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  await prisma.accountTransfer.create({
    data: {
      fromId,
      toId,
      amount,
      date: startOf(date),
      note: String(formData.get("note") ?? "").trim().slice(0, 200) || null,
      createdBy: user.name,
    },
  });
  refresh();
  await logActivity("kas", "pindah dana", `${formatIDR(amount)} antar akun, tanggal ${date}`, null, user);
  return { ok: true, message: `Pindah dana ${formatIDR(amount)} tersimpan.` };
}

export async function deleteTransfer(id: string) {
  await requireAdmin();
  const t = await prisma.accountTransfer.findUnique({ where: { id } });
  await prisma.accountTransfer.deleteMany({ where: { id } });
  refresh();
  if (t) await logActivity("kas", "hapus pindah dana", `${formatIDR(t.amount)} tanggal ${toWibDate(t.date)}`, id);
}
