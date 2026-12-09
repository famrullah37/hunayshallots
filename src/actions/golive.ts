"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { verifyPassword } from "@/lib/password";
import { GO_LIVE_KEY, TRIAL_RESET_KEY, getGoLive } from "@/lib/golive";
import { formatWibDate, isDate, toWibDate } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;

// Hand-entered channels: their orders are trial data. Website orders are real and are kept.
const MANUAL_CHANNELS = ["tiktok", "shopee", "instagram", "reseller", "pos"];

function refreshAll() {
  revalidatePath("/admin", "layout");
}

export async function getGoLiveSettings() {
  await requireAdmin();
  return getGoLive();
}

export async function saveGoLiveDate(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requireAdmin();
  const date = String(formData.get("date") ?? "");
  if (!isDate(date)) return { ok: false, message: "Tanggal tidak valid." };
  const before = (await getGoLive()).date;
  await prisma.siteSettings.upsert({ where: { key: GO_LIVE_KEY }, update: { value: date }, create: { key: GO_LIVE_KEY, value: date } });
  refreshAll();
  if (before !== date) await logActivity("sistem", "ubah tanggal go-live", `${before} → ${date}`);
  return { ok: true, message: `Tanggal go-live: ${formatWibDate(date)}.` };
}

/** How many trial rows a reset would remove (shown before confirming). */
export async function getResetPreview() {
  await requireAdmin();
  const [cash, transfers, manualOrders, payments, closings, movements, pos, opnames, openings, logs, materials, products, shipments, quotations] = await Promise.all([
    prisma.cashEntry.count(),
    prisma.accountTransfer.count(),
    prisma.marketplaceOrder.count(),
    prisma.orderPayment.count({ where: { channel: { in: MANUAL_CHANNELS } } }),
    prisma.cashClosing.count(),
    prisma.materialMovement.count(),
    prisma.productionOrder.count(),
    prisma.stockOpname.count(),
    prisma.stockOpening.count(),
    prisma.activityLog.count(),
    prisma.material.count({ where: { stock: { not: 0 } } }),
    prisma.product.count({ where: { stock: { not: 0 } } }),
    prisma.shipment.count({ where: { channel: { in: MANUAL_CHANNELS } } }),
    prisma.quotation.count(),
  ]);
  return [
    { label: "Transaksi kas (catat kas, pembelian)", n: cash },
    { label: "Pindah dana antar akun", n: transfers },
    { label: "Pesanan TikTok / Shopee / Instagram / Reseller / POS", n: manualOrders },
    { label: "No. resi pesanan tersebut", n: shipments },
    { label: "Quotation", n: quotations },
    { label: "Tanda lunas pesanan manual & POS", n: payments },
    { label: "Tutup kasir", n: closings },
    { label: "Riwayat stok bahan (beli, goreng, kemas, opname)", n: movements },
    { label: "PO Produksi", n: pos },
    { label: "Stock opname", n: opnames },
    { label: "Stok awal", n: openings },
    { label: "Log aktivitas", n: logs },
    { label: "Bahan / kemasan / curah yang stoknya diset 0", n: materials },
    { label: "Produk yang stoknya diset 0", n: products },
  ];
}

/**
 * Delete all trial transactions before go-live. Master data (products, prices, HPP, materials,
 * recipes, vendors, accounts, team, settings, website content) stays; website orders stay.
 * Only before the go-live date, and only with the word RESET plus the admin's own password.
 */
export async function resetTrialData(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const g = await getGoLive();
  if (g.live) return { ok: false, message: "Sudah lewat tanggal go-live: reset tidak bisa dipakai lagi." };
  if (String(formData.get("confirm") ?? "").trim() !== "RESET") return { ok: false, message: 'Ketik RESET (huruf besar) untuk konfirmasi.' };

  const password = String(formData.get("password") ?? "");
  let passwordOk = false;
  if (user.id === null) {
    const a = Buffer.from(password);
    const b = Buffer.from(process.env.ADMIN_PASSWORD ?? "");
    passwordOk = a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
  } else {
    const row = await prisma.adminUser.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
    passwordOk = Boolean(row && (await verifyPassword(password, row.passwordHash)));
  }
  if (!passwordOk) return { ok: false, message: "Password salah." };

  const manualIds = (await prisma.marketplaceOrder.findMany({ select: { id: true } })).map((o) => o.id);
  await prisma.$transaction([
    prisma.cashEntry.deleteMany(),
    prisma.accountTransfer.deleteMany(),
    prisma.orderPayment.deleteMany({ where: { channel: { in: MANUAL_CHANNELS } } }),
    prisma.stockDeduction.deleteMany({ where: { channel: { in: MANUAL_CHANNELS }, orderRef: { in: manualIds } } }),
    prisma.shipment.deleteMany({ where: { channel: { in: MANUAL_CHANNELS } } }),
    prisma.quotation.deleteMany(),
    prisma.marketplaceOrder.deleteMany(),
    prisma.cashClosing.deleteMany(),
    prisma.materialMovement.deleteMany(),
    prisma.productionOrder.deleteMany(),
    prisma.stockOpname.deleteMany(),
    prisma.stockOpening.deleteMany(),
    prisma.activityLog.deleteMany(),
    prisma.material.updateMany({ data: { stock: 0 } }),
    prisma.product.updateMany({ data: { stock: 0 } }),
    prisma.siteSettings.upsert({
      where: { key: TRIAL_RESET_KEY },
      update: { value: new Date().toISOString() },
      create: { key: TRIAL_RESET_KEY, value: new Date().toISOString() },
    }),
  ]);
  refreshAll();
  await logActivity("sistem", "reset data uji coba", `Semua transaksi uji coba dihapus, stok diset 0 (sebelum go-live ${g.date})`, null, user);
  return { ok: true, message: `Data uji coba dihapus pada ${formatWibDate(toWibDate(new Date()))}. Langkah berikutnya: isi Stok Awal dan Modal / saldo awal.` };
}
