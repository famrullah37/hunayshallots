// Passwords of admin accounts: the owner's from env, the team's from the database. Server only.

import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";

/** Constant-time string compare; hashing first makes both sides the same length. */
export function safeEqual(a: string, b: string | undefined): boolean {
  if (!b) return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** The password of a signed-in account, asked again before a sensitive change (null = the owner). */
export async function checkPassword(userId: string | null, password: string): Promise<boolean> {
  const typed = password.slice(0, 200);
  if (userId === null) return safeEqual(typed, process.env.ADMIN_PASSWORD);
  const row = await prisma.adminUser.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  return Boolean(row && (await verifyPassword(typed, row.passwordHash)));
}
