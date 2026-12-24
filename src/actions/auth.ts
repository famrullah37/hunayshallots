"use server";

import { logActivity } from "@/lib/activity";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { redis } from "@/lib/redis";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import crypto from "crypto";
import { clientIp } from "@/lib/client-ip";
import { can, homeFor, isRole, type Permission, type Role } from "@/lib/roles";

const COOKIE_NAME = "admin_token";
// Session lifetime in Redis without a heartbeat. Every open admin tab sends one each minute
// (IdleGuard), so closing all tabs ends the session within this time.
const ALIVE_TTL = 5 * 60;
// Separate marker of real activity (page views, mouse / keyboard). Without it for this long
// the session is ended. Keep in step with IDLE_MINUTES in src/lib/idle.ts.
const IDLE_TTL = 30 * 60;
const RATE_LIMIT_TTL = 60 * 15; // 15 minutes
const MAX_ATTEMPTS = 5;
// Per account as well, so guessing one password from many IPs is stopped too: 20 wrong
// passwords for a username lock it for an hour (the IP limit above still applies).
const USER_FAIL_TTL = 60 * 60;
const MAX_USER_FAILS = 20;
const userFailKey = (username: string) => `ratelimit:login-user:${username.toLowerCase()}`;

// Roles and their permissions live in @/lib/roles.
export type CurrentUser = { id: string | null; name: string; role: Role };

// Session values in Redis: "admin" for the owner account from env (also what
// sessions created before team accounts existed hold), "user:<id>" for team accounts.
const OWNER_SESSION = "admin";

function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

// Constant-time string compare; hashing first makes both sides the same length.
function safeEqual(a: string, b: string | undefined): boolean {
  if (!b) return false;
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function getRateLimitKey(ip: string) {
  return `ratelimit:admin:${ip}`;
}

function getSessionKey(token: string) {
  return `session:admin:${token}`;
}

function getActiveKey(token: string) {
  return `session:admin-active:${token}`;
}

export async function loginAction(formData: FormData) {
  // Capped: hashing a megabyte-long "password" would tie up the server (scrypt is slow on purpose).
  const username = String(formData.get("username") ?? "").trim().slice(0, 64);
  const password = String(formData.get("password") ?? "").slice(0, 200);

  // Rate limiting: max 5 attempts per 15 min per IP. A single shared key let anyone
  // lock the real admin out with a few wrong guesses. If Redis is unreachable,
  // skip rate limiting rather than crashing the whole login flow.
  const h = await headers();
  const ip = clientIp(h);
  const rateLimitKey = getRateLimitKey(ip);
  try {
    const attempts = await redis.incr(rateLimitKey);
    if (attempts === 1) {
      await redis.expire(rateLimitKey, RATE_LIMIT_TTL);
    }
    if (attempts > MAX_ATTEMPTS) {
      const ttl = await redis.ttl(rateLimitKey);
      redirect(`/admin/login?error=rate&ttl=${ttl}`);
    }
    if (username && Number(await redis.get(userFailKey(username))) >= MAX_USER_FAILS) {
      const ttl = await redis.ttl(userFailKey(username));
      redirect(`/admin/login?error=rate&ttl=${ttl}`);
    }
  } catch (err) {
    if ((err as Error & { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw err;
    console.error("[auth] rate limit check failed, skipping:", err);
  }

  let sessionValue: string | null = null;
  let role: Role = "admin";
  let who: { id: string | null; name: string; role: string } | null = null;

  // Evaluate both so the response time doesn't reveal which one was wrong.
  const ownerUser = safeEqual(username, process.env.ADMIN_USERNAME);
  const ownerPass = safeEqual(password, process.env.ADMIN_PASSWORD);
  if (ownerUser && ownerPass) {
    sessionValue = OWNER_SESSION;
    who = { id: null, name: process.env.ADMIN_USERNAME || "Admin", role: "admin" };
  } else {
    const user = await prisma.adminUser.findUnique({ where: { username } }).catch(() => null);
    if (user?.isActive && (await verifyPassword(password, user.passwordHash))) {
      sessionValue = `user:${user.id}`;
      role = isRole(user.role) ? user.role : "produksi";
      who = { id: user.id, name: user.name, role };
    }
  }

  if (!sessionValue) {
    if (username) {
      try {
        const fails = await redis.incr(userFailKey(username));
        if (fails === 1) await redis.expire(userFailKey(username), USER_FAIL_TTL);
      } catch {
        // Redis down: the login still fails, only the count is lost.
      }
    }
    await logActivity("tim", "login gagal", `username "${username.slice(0, 40)}" dari IP ${ip}`, null, { id: null, name: username.slice(0, 40) || "—", role: "—" });
    redirect("/admin/login?error=1");
  }

  let token: string;
  try {
    await redis.del(rateLimitKey, userFailKey(username)).catch(() => {});
    token = generateToken();
    await redis.setex(getSessionKey(token), ALIVE_TTL, sessionValue);
    await redis.setex(getActiveKey(token), IDLE_TTL, "1");
  } catch (err) {
    console.error("[auth] failed to create session in Redis:", err);
    redirect("/admin/login?error=redis");
  }

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    // No maxAge: a browser session cookie, gone when the browser is closed.
    path: "/",
  });

  await logActivity("tim", "login", `dari IP ${ip}`, null, who);
  redirect(homeFor(role));
}

export async function logoutAction() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (token) {
    const user = await getCurrentUser();
    if (user) await logActivity("tim", "logout", "", null, user);
    await redis.del(getSessionKey(token), getActiveKey(token));
  }

  cookieStore.delete(COOKIE_NAME);
  // No redirect here: the browser loads /admin/login in full (LogoutButton), so the menu bar goes too.
}

/**
 * Heartbeat from an open admin tab (every minute) and from each page view. Keeps the session
 * alive for ALIVE_TTL; `active` = the user did something since the last beat, which renews the
 * IDLE_TTL activity marker. No activity for IDLE_TTL, or no open tab for ALIVE_TTL, ends it.
 */
export async function keepAlive(active = true): Promise<boolean> {
  try {
    const token = (await cookies()).get(COOKIE_NAME)?.value;
    if (!token || token.length > 200) return false;
    const session = getSessionKey(token);
    // Extend only a real session: a made-up cookie must not leave keys behind in Redis.
    if ((await redis.expire(session, ALIVE_TTL)) !== 1) return false;
    if (active) await redis.setex(getActiveKey(token), IDLE_TTL, "1");
    else if (!(await redis.exists(getActiveKey(token)))) {
      await redis.del(session);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Logout after inactivity (from the browser's idle timer); logged as such. */
export async function idleLogoutAction() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (token) {
    const user = await getCurrentUser();
    if (user) await logActivity("tim", "logout otomatis", "tidak ada kegiatan 30 menit", null, user);
    await redis.del(getSessionKey(token), getActiveKey(token)).catch(() => {});
  }
  cookieStore.delete(COOKIE_NAME);
  // No redirect here: IdleGuard loads /admin/login?idle=1 in full, so the menu bar goes too.
}

// Role and active flag are read from the database on every call, so
// deactivating an account or changing its role takes effect immediately.
export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;

    const session = await redis.get(getSessionKey(token));
    if (session === OWNER_SESSION) return { id: null, name: process.env.ADMIN_USERNAME || "Admin", role: "admin" };
    if (!session?.startsWith("user:")) return null;

    const user = await prisma.adminUser.findUnique({ where: { id: session.slice(5) } });
    if (!user?.isActive) return null;
    return { id: user.id, name: user.name, role: isRole(user.role) ? user.role : "produksi" };
  } catch {
    return null;
  }
}

// Middleware only checks that the admin_token cookie is present, not that it
// maps to a live Redis session — every admin server action and page must call
// one of these itself or an attacker can forge the cookie and skip login entirely.
async function requireRole(roles: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  if (!roles.includes(user.role)) redirect(homeFor(user.role));
  return user;
}

/** Owner/admin only: dashboard, blog, videos, settings, team accounts. */
export async function requireAdmin(): Promise<CurrentUser> {
  return requireRole(["admin"]);
}

/** Admin or production team: quote requests, products. */
export async function requireTeam(): Promise<CurrentUser> {
  return requireRole(["admin", "produksi"]);
}

/** Any role that has this permission (see @/lib/roles). */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  if (!can(user.role, permission)) redirect(homeFor(user.role));
  return user;
}
