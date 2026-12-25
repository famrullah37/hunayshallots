// Vendor bank details in transfer requests: where they come from, and what the director is warned
// about. A changed account number is the usual way a payment is diverted, so a change is always
// logged and shown on the request. Server only.

import { prisma } from "@/lib/prisma";
import { decryptField } from "@/lib/field-crypto";
import { addDays, formatWibDate, startOf, toWibDate } from "@/lib/period";
import { vendorKey } from "@/lib/vendor";

/** Activity log action of a changed vendor account (refId = vendor id); the warning reads it back. */
export const BANK_CHANGE_ACTION = "ubah rekening";
/** The director is warned about an account changed in the last this many days. */
export const BANK_WARN_DAYS = 30;

type Bank = { bankName: string | null; bankAccount: string | null; bankHolder: string | null };

const digits = (v: string | null) => (v ?? "").replace(/[\s.-]/g, "");
const same = (a: string | null, b: string | null) => vendorKey(a ?? "") === vendorKey(b ?? "");

/** "BRI ••••1234": enough to recognise. Numbers are stored encrypted, so the log never holds a full one. */
export function maskBank(b: Pick<Bank, "bankName" | "bankAccount">): string {
  const n = digits(b.bankAccount);
  if (!n) return "tanpa rekening";
  return `${b.bankName ?? "Bank ?"} ${/^\d+$/.test(n) ? `••••${n.slice(-4)}` : "(tidak terbaca)"}`;
}

/** What changed between two sets of (decrypted) bank details, for the log; null = nothing. */
export function bankChange(before: Bank, after: Bank): string | null {
  const account = digits(before.bankAccount) !== digits(after.bankAccount) || !same(before.bankName, after.bankName);
  // Holder names are stored encrypted too: say that it changed, not the names.
  const holder = !same(before.bankHolder, after.bankHolder);
  if (!account && !holder) return null;
  return [account && `${maskBank(before)} → ${maskBank(after)}`, holder && "atas nama diubah"].filter(Boolean).join(", ");
}

const SELECT = { id: true, name: true, bankName: true, bankAccount: true, bankHolder: true } as const;
const decrypted = <T extends Bank>(v: T): T => ({ ...v, bankAccount: decryptField(v.bankAccount), bankHolder: decryptField(v.bankHolder) });

/** The vendor a debt belongs to, bank details decrypted (older purchases carry only the name). */
export async function vendorOfDebt(debt: { vendorId: string | null; vendor: string | null }) {
  if (debt.vendorId) {
    const v = await prisma.vendor.findUnique({ where: { id: debt.vendorId }, select: SELECT });
    return v && decrypted(v);
  }
  if (!debt.vendor) return null;
  const v = (await prisma.vendor.findMany({ select: SELECT })).find((x) => vendorKey(x.name) === vendorKey(debt.vendor!));
  return v ? decrypted(v) : null;
}

/**
 * Warnings per request id for transfers still to be paid (bank details already decrypted): the
 * account differs from Data Vendor, or the vendor's account was changed recently. A transfer that
 * is not for a debt is checked too when its payee has the name of a vendor.
 */
export async function transferWarnings(
  requests: ({ id: string; kind: string; vendorKey: string | null; payeeName: string | null } & Bank)[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const transfers = requests.filter((r) => r.kind === "transfer");
  if (!transfers.length) return out;
  const vendors = (await prisma.vendor.findMany({ select: SELECT })).map(decrypted);
  const changes = await prisma.activityLog.findMany({
    where: { module: "vendor", action: BANK_CHANGE_ACTION, at: { gte: startOf(addDays(toWibDate(new Date()), -BANK_WARN_DAYS)) } },
    orderBy: { at: "desc" },
  });
  for (const r of transfers) {
    const list: string[] = [];
    const name = r.vendorKey?.startsWith("name:") ? r.vendorKey.slice(5) : r.vendorKey ? null : r.payeeName;
    const v = vendors.find((x) => (name === null ? x.id === r.vendorKey : vendorKey(x.name) === vendorKey(name)));
    if (!v) {
      if (r.vendorKey) list.push("Vendor ini tidak ditemukan lagi di Data Vendor.");
    } else {
      const differs =
        digits(r.bankAccount) !== digits(v.bankAccount) || !same(r.bankName, v.bankName) || Boolean(r.bankHolder && !same(r.bankHolder, v.bankHolder));
      if (differs) list.push(`Rekening tujuan berbeda dengan Data Vendor ${v.name} saat ini (${maskBank(v)}).`);
      const c = changes.find((x) => x.refId === v.id);
      if (c) list.push(`Rekening vendor ini diubah ${formatWibDate(toWibDate(c.at))} oleh ${c.userName}. ${c.detail}.`);
    }
    if (list.length) out.set(r.id, list);
  }
  return out;
}
