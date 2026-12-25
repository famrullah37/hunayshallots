"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, requireAdmin, type CurrentUser } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { decryptField, encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { checkPassword } from "@/lib/credentials";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { TWO_FACTOR_OFFERED, checkSecondStep, enableTwoFactor, hasTwoFactor, newSecret, removeTwoFactor, spendTotp } from "@/lib/two-factor";

export type TwoFactorState = { ok: boolean; message?: string; secret?: string; uri?: string; codes?: string[] } | null;

const SETUP_TTL = 10 * 60;
const MAX_TRIES = 5;
const idOf = (u: CurrentUser) => u.id ?? "owner";
const setupKey = (u: CurrentUser) => `totp-setup:${idOf(u)}`;
const SIGNED_OUT = { ok: false, message: "Sesi berakhir. Silakan masuk lagi." };
const NOT_OFFERED = { ok: false, message: "Login 2 langkah belum dibuka." };
const TOO_MANY = { ok: false, message: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." };

/** At most 5 wrong passwords / codes per 15 minutes here; an open computer is no place to guess. */
async function allowTry(u: CurrentUser): Promise<boolean> {
  const key = `ratelimit:totp:${idOf(u)}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 15 * 60);
  return n <= MAX_TRIES;
}
const clearTries = (u: CurrentUser) => redis.del(`ratelimit:totp:${idOf(u)}`);

/** Step 1: a new secret for the authenticator app, kept (encrypted) until it is confirmed. */
export async function startTwoFactor(_prev: TwoFactorState, _formData: FormData): Promise<TwoFactorState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  if (!TWO_FACTOR_OFFERED) return NOT_OFFERED;
  if (!isEncryptionReady()) return { ok: false, message: "Kunci enkripsi (DATA_ENCRYPTION_KEY) belum diatur di server. Hubungi admin teknis." };
  if (await hasTwoFactor(user.id)) return { ok: false, message: "Login 2 langkah sudah aktif." };
  const secret = newSecret();
  await redis.setex(setupKey(user), SETUP_TTL, encryptField(secret)!);
  const label = encodeURIComponent(`Hunay Admin:${user.name}`);
  return { ok: true, secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("Hunay Admin")}` };
}

/** Step 2: password + a code from the app prove that it works; returns the recovery codes once. */
export async function confirmTwoFactor(_prev: TwoFactorState, formData: FormData): Promise<TwoFactorState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  if (!TWO_FACTOR_OFFERED) return NOT_OFFERED;
  if (await hasTwoFactor(user.id)) return { ok: false, message: "Login 2 langkah sudah aktif." };
  if (!(await allowTry(user))) return TOO_MANY;
  const secret = decryptField(await redis.get(setupKey(user)));
  if (!secret) return { ok: false, message: "Waktu penyiapan habis. Muat ulang halaman, lalu mulai lagi." };
  if (!(await checkPassword(user.id, String(formData.get("password") ?? "")))) return { ok: false, message: "Password salah." };
  if (!(await spendTotp(user.id, secret, String(formData.get("code") ?? "").replace(/\s/g, "")))) return { ok: false, message: "Kode salah atau sudah dipakai. Tunggu kode berikutnya, lalu coba lagi." };
  const codes = await enableTwoFactor(user.id, secret);
  await redis.del(setupKey(user));
  await clearTries(user);
  await logActivity("tim", "aktifkan login 2 langkah", "", user.id, user);
  return { ok: true, codes };
}

export async function disableTwoFactor(_prev: TwoFactorState, formData: FormData): Promise<TwoFactorState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  if (!(await allowTry(user))) return TOO_MANY;
  if (!(await checkPassword(user.id, String(formData.get("password") ?? "")))) return { ok: false, message: "Password salah." };
  if (!(await checkSecondStep(user.id, String(formData.get("code") ?? "")))) return { ok: false, message: "Kode salah atau sudah dipakai." };
  await removeTwoFactor(user.id);
  await clearTries(user);
  await logActivity("tim", "matikan login 2 langkah", "", user.id, user);
  revalidatePath("/admin/keamanan");
  return { ok: true, message: "Login 2 langkah dimatikan." };
}

/** Admin: a team member lost the phone and the recovery codes. */
export async function resetTwoFactor(userId: string) {
  const admin = await requireAdmin();
  const u = await prisma.adminUser.findUnique({ where: { id: String(userId) }, select: { id: true, name: true, username: true } });
  if (!u) return;
  if (await removeTwoFactor(u.id)) await logActivity("tim", "reset login 2 langkah", `${u.name} (${u.username})`, u.id, admin);
  revalidatePath("/admin/users");
}
