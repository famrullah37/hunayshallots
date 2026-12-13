"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { encryptField, isEncrypted, isEncryptionReady } from "@/lib/field-crypto";

export type FormResult = { ok: boolean; message: string } | null;

/** How many bank numbers / holder names are still stored as plain text, and whether the key is set. */
export async function getEncryptionStatus() {
  await requireAdmin();
  const [vendors, accounts] = await Promise.all([
    prisma.vendor.findMany({ select: { bankAccount: true, bankHolder: true } }),
    prisma.account.findMany({ select: { accountNumber: true, holderName: true } }),
  ]);
  const plain = (v: string | null) => Boolean(v) && !isEncrypted(v);
  const pending =
    vendors.filter((v) => plain(v.bankAccount) || plain(v.bankHolder)).length +
    accounts.filter((a) => plain(a.accountNumber) || plain(a.holderName)).length;
  return { ready: isEncryptionReady(), pending };
}

/** Encrypt bank numbers and holder names saved before encryption was turned on. */
export async function encryptExistingData(_prev: FormResult, _formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  if (!isEncryptionReady()) return { ok: false, message: "Kunci enkripsi (DATA_ENCRYPTION_KEY) belum diatur di server." };
  const [vendors, accounts] = await Promise.all([
    prisma.vendor.findMany({ select: { id: true, bankAccount: true, bankHolder: true } }),
    prisma.account.findMany({ select: { id: true, accountNumber: true, holderName: true } }),
  ]);
  let n = 0;
  await prisma.$transaction(async (tx) => {
    for (const v of vendors) {
      if ((v.bankAccount && !isEncrypted(v.bankAccount)) || (v.bankHolder && !isEncrypted(v.bankHolder))) {
        await tx.vendor.update({ where: { id: v.id }, data: { bankAccount: encryptField(v.bankAccount), bankHolder: encryptField(v.bankHolder) } });
        n++;
      }
    }
    for (const a of accounts) {
      if ((a.accountNumber && !isEncrypted(a.accountNumber)) || (a.holderName && !isEncrypted(a.holderName))) {
        await tx.account.update({ where: { id: a.id }, data: { accountNumber: encryptField(a.accountNumber), holderName: encryptField(a.holderName) } });
        n++;
      }
    }
  });
  revalidatePath("/admin/settings");
  await logActivity("sistem", "enkripsi data", `${n} data rekening dienkripsi`, null, user);
  return { ok: true, message: n ? `${n} data rekening (vendor & akun) sekarang terenkripsi.` : "Semua data rekening sudah terenkripsi." };
}
