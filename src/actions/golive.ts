"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { verifyPassword } from "@/lib/password";
import { GO_LIVE_KEY, TRIAL_RESET_KEY, getGoLive } from "@/lib/golive";
import { formatWibDate, isDate, toWibDate } from "@/lib/period";
import { clearLocalOrders, isLocalOrdersEnabled } from "@/lib/bawanghunay";

export type FormResult = { ok: boolean; message: string } | null;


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
  const current = await getGoLive();
  // Moving the date forward after go-live would open "reset data uji coba" again on real books.
  if (current.live) return { ok: false, message: "Sudah go-live: tanggalnya terkunci." };
  // A past date would lock at once, so a typing mistake could not be put right.
  if (date < toWibDate(new Date())) return { ok: false, message: "Tanggal go-live tidak boleh sebelum hari ini." };
  const before = current.date;
  await prisma.siteSettings.upsert({ where: { key: GO_LIVE_KEY }, update: { value: date }, create: { key: GO_LIVE_KEY, value: date } });
  refreshAll();
  if (before !== date) await logActivity("sistem", "ubah tanggal go-live", `${before} → ${date}`);
  return { ok: true, message: `Tanggal go-live: ${formatWibDate(date)}.` };
}

/** How many trial rows a reset would remove (shown before confirming). */
export async function getResetPreview() {
  await requireAdmin();
  const [invoicesN, stockReqN, requestsN, vendorPays, cash, transfers, manualOrders, webOrders, payments, closings, movements, pos, opnames, openings, logs, materials, shipments, quotations, deductions] = await Promise.all([
    prisma.invoice.count(),
    prisma.stockRequest.count(),
    prisma.paymentRequest.count(),
    prisma.vendorPayment.count(),
    prisma.cashEntry.count(),
    prisma.accountTransfer.count(),
    prisma.marketplaceOrder.count(),
    prisma.order.count(),
    prisma.orderPayment.count(),
    prisma.cashClosing.count(),
    prisma.materialMovement.count(),
    prisma.productionOrder.count(),
    prisma.stockOpname.count(),
    prisma.stockOpening.count(),
    prisma.activityLog.count(),
    prisma.material.count({ where: { stock: { not: 0 } } }),
    prisma.shipment.count(),
    prisma.quotation.count(),
    prisma.stockDeduction.count(),
  ]);
  return [
    { label: "Transaksi kas (catat kas, pembelian, termasuk pembelian tempo / hutang)", n: cash },
    { label: "Pembayaran hutang vendor", n: vendorPays },
    { label: "Pengajuan pembayaran (kas harian & transfer)", n: requestsN },
    { label: "Permintaan stok", n: stockReqN },
    { label: "Invoice", n: invoicesN },
    { label: "Pindah dana antar akun", n: transfers },
    { label: "Pesanan TikTok / Shopee / Instagram / Reseller / POS", n: manualOrders },
    { label: "Pesanan website hunayshallots.com", n: webOrders },
    { label: "No. resi semua pesanan", n: shipments },
    { label: "Catatan potong stok pesanan", n: deductions },
    { label: "Quotation", n: quotations },
    { label: "Tanda lunas semua pesanan (saldo akun jadi 0)", n: payments },
    { label: "Tutup kasir", n: closings },
    { label: "Riwayat stok bahan (beli, goreng, kemas, opname)", n: movements },
    { label: "PO Produksi", n: pos },
    { label: "Stock opname", n: opnames },
    { label: "Stok awal", n: openings },
    { label: "Log aktivitas", n: logs },
    { label: "Bahan baku / kemasan / curah yang stoknya diset 0", n: materials },
  ];
}

/**
 * Delete all trial transactions before go-live: every order (manual, POS, hunayshallots.com and
 * bawanghunay.com), cash, payments (account balances become 0) and material stock (set to 0).
 * Product stock and master data (products, prices, HPP, materials, recipes, vendors, accounts,
 * team, settings, website content, inquiries) stay.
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

  // bawanghunay.com keeps its orders in its own storage: clear those first, stop if it fails.
  if (isLocalOrdersEnabled && !(await clearLocalOrders())) {
    return { ok: false, message: "Pesanan bawanghunay.com gagal dihapus (tidak terhubung). Reset dibatalkan, coba lagi." };
  }
  await prisma.$transaction([
    prisma.vendorPayment.deleteMany(),
    prisma.paymentRequest.deleteMany(),
    prisma.stockRequest.deleteMany(),
    prisma.invoice.deleteMany(),
    prisma.cashEntry.deleteMany(),
    prisma.accountTransfer.deleteMany(),
    prisma.orderPayment.deleteMany(),
    prisma.orderInstallment.deleteMany(),
    prisma.stockDeduction.deleteMany(),
    prisma.shipment.deleteMany(),
    prisma.quotation.deleteMany(),
    prisma.exportDeal.deleteMany(),
    prisma.marketplaceOrder.deleteMany(),
    prisma.order.deleteMany(),
    prisma.cashClosing.deleteMany(),
    prisma.materialMovement.deleteMany(),
    prisma.productionOrder.deleteMany(),
    prisma.productionOrderComponent.deleteMany(),
    prisma.stockOpname.deleteMany(),
    prisma.stockOpening.deleteMany(),
    prisma.activityLog.deleteMany(),
    prisma.material.updateMany({ data: { stock: 0 } }),
    prisma.siteSettings.upsert({
      where: { key: TRIAL_RESET_KEY },
      update: { value: new Date().toISOString() },
      create: { key: TRIAL_RESET_KEY, value: new Date().toISOString() },
    }),
  ]);
  refreshAll();
  await logActivity("sistem", "reset data uji coba", `Semua pesanan & transaksi uji coba dihapus, saldo akun 0, stok bahan 0, stok produk tetap (sebelum go-live ${g.date})`, null, user);
  return { ok: true, message: `Data uji coba dihapus pada ${formatWibDate(toWibDate(new Date()))}. Stok produk tetap. Langkah berikutnya: isi Stok Awal bahan dan catat Modal / saldo awal di Kas.` };
}
