// Two-step login (backlog #24): a code from an authenticator app besides the password. Optional
// per account. Kept encrypted in site_settings under "totp:<user id | owner>", so the owner
// account from env can have it too and no table changes. Server only.

import crypto from "crypto";
import { decryptField, encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { base32, matchTotp } from "@/lib/totp";

/**
 * Switch for the whole feature. Off (25 Dec 2026): the team is not used to it yet, so nobody can turn
 * it on and the menu is hidden. Set to true to offer it; an account that has it on keeps needing the code.
 */
export const TWO_FACTOR_OFFERED: boolean = false;

type Stored = { secret: string; recovery: string[] };

const keyOf = (userId: string | null) => `totp:${userId ?? "owner"}`;
const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const RECOVERY_CODES = 8;

export const newSecret = () => base32(crypto.randomBytes(20));

function parse(value: string): Stored | null {
  try {
    const d = JSON.parse(decryptField(value) ?? "") as Stored;
    return typeof d.secret === "string" && Array.isArray(d.recovery) ? d : null;
  } catch {
    return null;
  }
}

/** Whether the account has it on. An unreadable value counts as on: never let anyone in by default. */
export async function hasTwoFactor(userId: string | null): Promise<boolean> {
  return (await prisma.siteSettings.count({ where: { key: keyOf(userId) } })) > 0;
}

export async function recoveryCodesLeft(userId: string | null): Promise<number> {
  const row = await prisma.siteSettings.findUnique({ where: { key: keyOf(userId) } });
  return (row && parse(row.value)?.recovery.length) || 0;
}

/** Ids of the accounts that have it on ("owner" for the account from env). */
export async function twoFactorIds(): Promise<Set<string>> {
  const rows = await prisma.siteSettings.findMany({ where: { key: { startsWith: "totp:" } }, select: { key: true } });
  return new Set(rows.map((r) => r.key.slice(5)));
}

/** Turn it on; returns the recovery codes, shown once and stored only as hashes. */
export async function enableTwoFactor(userId: string | null, secret: string): Promise<string[]> {
  if (!isEncryptionReady()) throw new Error("Kunci enkripsi (DATA_ENCRYPTION_KEY) belum diatur di server.");
  const codes = Array.from({ length: RECOVERY_CODES }, () => base32(crypto.randomBytes(7)).slice(0, 10));
  const value = encryptField(JSON.stringify({ secret, recovery: codes.map(hash) } satisfies Stored))!;
  const key = keyOf(userId);
  await prisma.siteSettings.upsert({ where: { key }, update: { value }, create: { key, value } });
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

export async function removeTwoFactor(userId: string | null): Promise<boolean> {
  return (await prisma.siteSettings.deleteMany({ where: { key: keyOf(userId) } })).count > 0;
}

/** A code works once: whoever sees it typed cannot use it again. */
export async function spendTotp(userId: string | null, secret: string, code: string): Promise<boolean> {
  const step = matchTotp(secret, code);
  if (step === null) return false;
  return (await redis.set(`totp-used:${keyOf(userId)}:${step}`, "1", "EX", 120, "NX")) === "OK";
}

/** Check a code from the app, or a recovery code (used up). */
export async function checkSecondStep(userId: string | null, input: string): Promise<"code" | "recovery" | null> {
  const key = keyOf(userId);
  const row = await prisma.siteSettings.findUnique({ where: { key } });
  const data = row && parse(row.value);
  if (!row || !data) return null;
  const typed = input.toUpperCase().replace(/[\s-]/g, "").slice(0, 20);
  if (await spendTotp(userId, data.secret, typed)) return "code";
  const h = hash(typed);
  if (typed.length !== 10 || !data.recovery.includes(h)) return null;
  // Only when nobody changed it meanwhile, so one code cannot be used twice at the same moment.
  const value = encryptField(JSON.stringify({ ...data, recovery: data.recovery.filter((x) => x !== h) }))!;
  const { count } = await prisma.siteSettings.updateMany({ where: { key, value: row.value }, data: { value } });
  return count ? "recovery" : null;
}
