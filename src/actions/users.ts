"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { requireAdmin } from "@/actions/auth";
import { isRole } from "@/lib/roles";
import { endUserSessions } from "@/lib/sessions";

export type UserFormState = { ok: boolean; error?: string };

const MIN_PASSWORD = 8;

export async function getUsers() {
  await requireAdmin();
  return prisma.adminUser.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, username: true, role: true, isActive: true, createdAt: true },
  });
}

export async function createUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = isRole(formData.get("role")) ? String(formData.get("role")) : "produksi";

  if (!name || !username || !password) return { ok: false, error: "Semua kolom wajib diisi." };
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return { ok: false, error: "Username 3–32 karakter: huruf kecil, angka, titik, strip atau garis bawah." };
  }
  if (username === process.env.ADMIN_USERNAME?.toLowerCase()) {
    return { ok: false, error: "Username ini dipakai akun admin utama." };
  }
  if (password.length < MIN_PASSWORD) return { ok: false, error: `Password minimal ${MIN_PASSWORD} karakter.` };
  if (password.length > 200) return { ok: false, error: "Password maksimal 200 karakter." };

  const exists = await prisma.adminUser.findUnique({ where: { username } });
  if (exists) return { ok: false, error: "Username sudah dipakai." };

  await prisma.adminUser.create({
    data: { name, username, role, passwordHash: await hashPassword(password) },
  });
  revalidatePath("/admin/users");
  await logActivity("tim", "tambah akun", `${name} (${username}, ${role})`);
  return { ok: true };
}

export async function setUserActive(id: string, isActive: boolean) {
  await requireAdmin();
  const u = await prisma.adminUser.update({ where: { id }, data: { isActive } });
  // A deactivated account is signed out on every device at once.
  const ended = isActive ? 0 : await endUserSessions(id);
  await logActivity("tim", isActive ? "aktifkan akun" : "nonaktifkan akun", `${u.name} (${u.username})${ended ? ` · ${ended} sesi diakhiri` : ""}`, id);
  revalidatePath("/admin/users");
}

export async function resetUserPassword(id: string, _prev: UserFormState, formData: FormData): Promise<UserFormState> {
  await requireAdmin();
  const password = String(formData.get("password") ?? "");
  if (password.length < MIN_PASSWORD) return { ok: false, error: `Password minimal ${MIN_PASSWORD} karakter.` };
  if (password.length > 200) return { ok: false, error: "Password maksimal 200 karakter." };
  const u = await prisma.adminUser.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
  // Whoever signed in with the old password is signed out now.
  const ended = await endUserSessions(id);
  await logActivity("tim", "reset password", `${u.name} (${u.username})${ended ? ` · ${ended} sesi diakhiri` : ""}`, id);
  return { ok: true };
}
