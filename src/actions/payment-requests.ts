"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { nextDocNumber } from "@/lib/doc-number";
import { Prisma } from "@/generated/prisma/client";
import { getCurrentUser, requirePermission, type CurrentUser } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { TRANSFER_CATEGORIES } from "@/lib/cash";
import { can } from "@/lib/roles";
import { decryptField, encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { allocateVendorPayment, owedToVendor } from "@/lib/payables-server";
import { vendorOfDebt } from "@/lib/vendor-bank";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";

export type FormResult = { ok: boolean; message: string } | null;

function refresh() {
  revalidatePath("/admin/pengajuan");
  revalidatePath("/admin/hutang");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/neraca");
  revalidatePath("/admin");
}

/** Who approves: the director, and the admin (the highest role). */
async function approverCheck(user: CurrentUser): Promise<boolean> {
  return can(user.role, "approvePayments");
}

export async function canApprovePayments(): Promise<boolean> {
  const user = await getCurrentUser();
  return user ? approverCheck(user) : false;
}


export type PaymentRequestRow = Awaited<ReturnType<typeof getPaymentRequests>>[number];

/** Open requests plus the last 40 decided ones, newest first. Bank details decrypted. */
export async function getPaymentRequests() {
  await requirePermission("viewFinance");
  const [open, done] = await Promise.all([
    prisma.paymentRequest.findMany({ where: { status: { in: ["diajukan", "disetujui"] } }, orderBy: { createdAt: "asc" } }),
    prisma.paymentRequest.findMany({ where: { status: { in: ["selesai", "ditolak", "dibatalkan"] } }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  return [...open, ...done].map((r) => ({ ...r, bankAccount: decryptField(r.bankAccount), bankHolder: decryptField(r.bankHolder) }));
}

/** Transfer requests for vendor debts still waiting for the director, per vendor key. */
export async function pendingByVendor(): Promise<Map<string, { amount: number; numbers: string[] }>> {
  await requirePermission("viewFinance");
  const open = await prisma.paymentRequest.findMany({
    where: { kind: "transfer", vendorKey: { not: null }, status: { in: ["diajukan", "disetujui"] } },
    select: { vendorKey: true, amount: true, number: true },
    orderBy: { createdAt: "asc" },
  });
  const map = new Map<string, { amount: number; numbers: string[] }>();
  for (const r of open) {
    const m = map.get(r.vendorKey!) ?? { amount: 0, numbers: [] };
    m.amount += r.amount;
    m.numbers.push(r.number);
    map.set(r.vendorKey!, m);
  }
  return map;
}

/** Counts for the dashboard and the menu. */
export async function getPaymentRequestCounts() {
  await requirePermission("viewFinance");
  const since = startOf(addDays(toWibDate(new Date()), -2));
  const [waiting, approved, recentDone] = await Promise.all([
    prisma.paymentRequest.count({ where: { status: "diajukan" } }),
    prisma.paymentRequest.count({ where: { status: "disetujui" } }),
    prisma.paymentRequest.count({ where: { status: { in: ["selesai", "ditolak"] }, decidedAt: { gte: since } } }),
  ]);
  return { waiting, approved, recentDone };
}

/** Finance / admin asks for daily cash ("kas") or a bank transfer ("transfer"). */
export async function createPaymentRequest(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("requestPayments");
  const kind = String(formData.get("kind") ?? "");
  const amount = Number(String(formData.get("amount") ?? "").replace(/\D/g, ""));
  const purpose = String(formData.get("purpose") ?? "").trim().slice(0, 1000);
  if (kind !== "kas" && kind !== "transfer") return { ok: false, message: "Pilih jenis pengajuan." };
  if (!Number.isFinite(amount) || amount <= 0 || amount > 2_000_000_000) return { ok: false, message: "Isi nominalnya." };
  if (!purpose) return { ok: false, message: kind === "kas" ? "Isi rincian kebutuhannya." : "Isi untuk apa transfer ini." };

  // The number is picked when the request is saved (see below), so two at once never share one.
  const data: Prisma.PaymentRequestCreateInput = {
    number: "",
    kind,
    amount,
    purpose,
    requestedBy: user.name,
    requestedById: user.id,
  };

  if (kind === "kas") {
    const forDate = String(formData.get("forDate") ?? "");
    const toAccountId = String(formData.get("toAccountId") ?? "");
    if (!isDate(forDate) || forDate < toWibDate(new Date()) || forDate > addDays(toWibDate(new Date()), 30))
      return { ok: false, message: "Tanggal kebutuhan: hari ini sampai 30 hari ke depan." };
    const to = await prisma.account.findFirst({ where: { id: toAccountId, isActive: true, type: "tunai" }, select: { id: true } });
    if (!to) return { ok: false, message: "Pilih akun kas tunai Keuangan yang menerima uangnya." };
    data.forDate = startOf(forDate);
    data.toAccountId = to.id;
  } else {
    const vendorKey = String(formData.get("vendorKey") ?? "") || null;
    const category = String(formData.get("category") ?? "") || null;
    let payeeName = String(formData.get("payeeName") ?? "").trim().slice(0, 120);
    let bankName = String(formData.get("bankName") ?? "").trim().slice(0, 60);
    let bankAccount = String(formData.get("bankAccount") ?? "").replace(/[\s.-]/g, "");
    let bankHolder = String(formData.get("bankHolder") ?? "").trim().slice(0, 100);
    const owed = vendorKey ? await owedToVendor(prisma, vendorKey) : null;
    if (owed) {
      if (!owed.owed) return { ok: false, message: "Vendor ini tidak punya hutang tempo yang terbuka." };
      // A debt is paid to the account in Data Vendor, whatever the form sent: changing that account
      // is logged and shown to the director, typing another one here would not be.
      const v = await vendorOfDebt(owed);
      if (!v) return { ok: false, message: `Vendor ${owed.vendor ?? "ini"} belum terdaftar di Data Vendor. Tambahkan dulu, lengkap dengan rekeningnya.` };
      if (!v.bankName || !v.bankAccount) return { ok: false, message: `Rekening ${v.name} belum ada di Data Vendor. Lengkapi dulu, lalu ajukan lagi.` };
      payeeName = v.name;
      bankName = v.bankName;
      bankAccount = v.bankAccount.replace(/[\s.-]/g, "");
      bankHolder = v.bankHolder ?? "";
      if (!/^\d{4,30}$/.test(bankAccount) || bankHolder === "(terenkripsi)")
        return { ok: false, message: `Rekening ${v.name} di Data Vendor tidak terbaca atau tidak valid. Hubungi admin.` };
    }
    if (!payeeName || !bankName || !bankAccount) return { ok: false, message: "Isi penerima, bank dan no. rekening tujuan." };
    if (!/^\d{4,30}$/.test(bankAccount)) return { ok: false, message: "No. rekening hanya boleh berisi angka." };
    if (!isEncryptionReady())
      return { ok: false, message: "Kunci enkripsi data belum diatur di server (DATA_ENCRYPTION_KEY), jadi no. rekening belum bisa disimpan." };
    if (vendorKey && owed) {
      if (amount > owed.owed) return { ok: false, message: `Lebih dari sisa hutang ${owed.vendor ?? "vendor"} (${formatIDR(owed.owed)}).` };
      // Requests still waiting for the director already cover part of the debt: never ask twice.
      const pending = (await pendingByVendor()).get(vendorKey);
      if (pending && amount > owed.owed - pending.amount)
        return {
          ok: false,
          message: `${pending.numbers.join(", ")} (${formatIDR(pending.amount)}) untuk ${owed.vendor ?? "vendor ini"} masih menunggu Direktur. Sisa yang belum diajukan ${formatIDR(Math.max(owed.owed - pending.amount, 0))}.`,
        };
    } else if (!category || !TRANSFER_CATEGORIES.includes(category)) {
      return { ok: false, message: "Pilih kategori pengeluarannya (atau ajukan dari halaman Hutang untuk bayar vendor)." };
    }
    Object.assign(data, {
      vendorKey,
      category: vendorKey ? null : category,
      payeeName,
      bankName,
      bankAccount: encryptField(bankAccount),
      bankHolder: encryptField(bankHolder || null),
    });
  }

  const r = await prisma.$transaction(async (tx) =>
    tx.paymentRequest.create({
      data: {
        ...data,
        number: await nextDocNumber(tx, "PJ", async (t, prefix) =>
          (await t.paymentRequest.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } })).map((x) => x.number),
        ),
      },
    }),
  );
  refresh();
  await logActivity("kas", "ajukan pembayaran", `${r.number} · ${kind === "kas" ? "kas harian" : "transfer"} ${formatIDR(amount)} · ${purpose.slice(0, 80)}`, r.id, user);
  return { ok: true, message: `${r.number} diajukan ke Direktur: ${formatIDR(amount)}.` };
}

/** The requester (or admin) withdraws a request that is not decided yet. */
export async function cancelPaymentRequest(id: string): Promise<string | void> {
  const user = await requirePermission("requestPayments");
  const r = await prisma.paymentRequest.findUnique({ where: { id } });
  if (!r) return;
  if (user.role !== "admin" && r.requestedById !== user.id) return "Hanya yang mengajukan atau admin yang bisa membatalkan.";
  const { count } = await prisma.paymentRequest.updateMany({ where: { id, status: "diajukan" }, data: { status: "dibatalkan", decidedBy: user.name, decidedAt: new Date() } });
  if (!count) return "Pengajuan ini sudah diproses Direktur, tidak bisa dibatalkan.";
  refresh();
  await logActivity("kas", "batal pengajuan", `${r.number} · ${formatIDR(r.amount)}`, id, user);
}

/** Director: approve or reject (with a note). */
export async function decidePaymentRequest(id: string, approve: boolean, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("viewFinance");
  if (!(await approverCheck(user))) return { ok: false, message: "Hanya Direktur yang bisa menyetujui." };
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  if (!approve && !note) return { ok: false, message: "Tulis alasan penolakan." };
  const r = await prisma.paymentRequest.findUnique({ where: { id } });
  if (!r) return { ok: false, message: "Pengajuan tidak ditemukan." };
  const { count } = await prisma.paymentRequest.updateMany({
    where: { id, status: "diajukan" },
    data: { status: approve ? "disetujui" : "ditolak", decidedBy: user.name, decidedAt: new Date(), decisionNote: note },
  });
  if (!count) return { ok: false, message: "Pengajuan ini sudah diproses." };
  refresh();
  await logActivity("kas", approve ? "setujui pengajuan" : "tolak pengajuan", `${r.number} · ${formatIDR(r.amount)}${note ? ` · ${note}` : ""}`, id, user);
  return { ok: true, message: approve ? `${r.number} disetujui. Tandai "sudah ditransfer" setelah uangnya dikirim.` : `${r.number} ditolak.` };
}

/**
 * Director: the money has moved. Approves first when still waiting. Books it in the same
 * transaction: kas → transfer into the finance cash account; transfer → vendor payment or a
 * cash-out entry from the chosen bank account.
 */
export async function completePaymentRequest(id: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("viewFinance");
  if (!(await approverCheck(user))) return { ok: false, message: "Hanya Direktur yang bisa memproses pembayaran." };
  const fromAccountId = String(formData.get("fromAccountId") ?? "");
  const date = String(formData.get("date") ?? "");
  const doneNote = String(formData.get("doneNote") ?? "").trim().slice(0, 300) || null;
  if (!isDate(date) || date > toWibDate(new Date())) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  const from = await prisma.account.findFirst({ where: { id: fromAccountId, isActive: true }, select: { id: true, name: true, type: true } });
  if (!from) return { ok: false, message: "Pilih akun / bank yang dipakai." };

  let done;
  try {
    done = await prisma.$transaction(
      async (tx) => {
        const r = await tx.paymentRequest.findUnique({ where: { id } });
        if (!r || !["diajukan", "disetujui"].includes(r.status)) throw new Error("Pengajuan ini sudah diproses atau dibatalkan.");
        // A transfer leaves a bank / e-wallet account; daily cash may come from any other account.
        if (r.kind === "transfer" && from.type === "tunai") throw new Error("Transfer harus dari rekening bank / e-wallet, bukan kas tunai.");
        if (r.kind === "kas") {
          if (!r.toAccountId || r.toAccountId === from.id) throw new Error("Akun sumber harus berbeda dengan kas Keuangan.");
          await tx.accountTransfer.create({
            data: { fromId: from.id, toId: r.toAccountId, amount: r.amount, date: startOf(date), note: `Kas harian ${r.number}`, createdBy: user.name },
          });
        } else if (r.vendorKey) {
          await allocateVendorPayment(tx, {
            vendorKey: r.vendorKey,
            amount: r.amount,
            date,
            accountId: from.id,
            note: `Transfer ${r.number}${doneNote ? ` · ${doneNote}` : ""}`,
            createdBy: user.name,
          });
        } else {
          await tx.cashEntry.create({
            data: {
              type: "out",
              category: r.category ?? "Lain-lain",
              amount: r.amount,
              date: startOf(date),
              note: [`Transfer ${r.number}`, r.purpose.slice(0, 150), doneNote].filter(Boolean).join(" · "),
              vendor: r.payeeName,
              accountId: from.id,
              createdBy: user.name,
              createdById: user.id,
            },
          });
        }
        await tx.paymentRequest.update({
          where: { id },
          data: {
            status: "selesai",
            ...(r.status === "diajukan" ? { decidedBy: user.name, decidedAt: new Date() } : {}),
            doneBy: user.name,
            doneAt: new Date(),
            paidDate: startOf(date),
            fromAccountId: from.id,
            doneNote,
          },
        });
        return r;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (e) {
    if ((e as { code?: string }).code === "P2034") return { ok: false, message: "Sedang diproses di tempat lain. Muat ulang halaman." };
    return { ok: false, message: e instanceof Error ? e.message : "Gagal menyimpan." };
  }
  refresh();
  await logActivity(
    "kas",
    done.kind === "kas" ? "kas harian diserahkan" : "transfer selesai",
    `${done.number} · ${formatIDR(done.amount)} dari ${from.name} · tanggal ${date}${done.payeeName ? ` · ke ${done.payeeName}` : ""}`,
    id,
    user,
  );
  return {
    ok: true,
    message: `${done.number} selesai: ${formatIDR(done.amount)} dari ${from.name}. Admin & Keuangan sudah bisa melihatnya.`,
  };
}
