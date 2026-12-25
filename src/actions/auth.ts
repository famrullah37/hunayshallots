"use server";

import { logActivity } from "@/lib/activity";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { redis } from "@/lib/redis";
import { prisma } from "@/lib/prisma";
import { DUMMY_HASH, verifyPassword } from "@/lib/password";
import crypto from "crypto";
import { safeEqual } from "@/lib/credentials";
import { checkSecondStep, hasTwoFactor } from "@/lib/two-factor";
import { clientIp } from "@/lib/client-ip";
import { can, homeFor, isRole, type Permission, type Role } from "@/lib/roles";
import { readSession, sealSession, sessionId, verifySession } from "@/lib/session-token";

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
// Where this username signed in before (30 days): the account lock does not apply there, so nobody
// outside can lock the team out by typing wrong passwords. The limit per IP still does.
const KNOWN_IP_TTL = 30 * 24 * 60 * 60;
const knownIpKey = (username: string, ip: string) => `login-known:${sessionId(`${username.toLowerCase()}|${ip}`)}`;

// Roles and their permissions live in @/lib/roles.
export type CurrentUser = { id: string | null; name: string; role: Role };

// Session values in Redis are signed, see @/lib/session-token. What a session is tied to: the
// owner's username + password from env, or the password hash of a team account.
const ownerCredential = () => `${process.env.ADMIN_USERNAME}\n${process.env.ADMIN_PASSWORD}`;

function generateToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function getRateLimitKey(ip: string) {
  return `ratelimit:admin:${ip}`;
}

function getSessionKey(token: string) {
  return `session:admin:${sessionId(token)}`;
}

function getActiveKey(token: string) {
  return `session:admin-active:${sessionId(token)}`;
}

// Between the password and the code of a two-step login. Its value is sealed for another purpose
// than a session, so it can never be used as one.
const SECOND_STEP_COOKIE = "admin_2fa";
const SECOND_STEP_TTL = 5 * 60;
const MAX_SECOND_STEP_TRIES = 5;
const secondStepKey = (token: string) => `login-2fa:${sessionId(token)}`;
const secondStepTriesKey = (token: string) => `login-2fa-tries:${sessionId(token)}`;
const secondStepCredential = (credential: string) => `second step\n${credential}`;

type Login = { userId: string | null; username: string; name: string; role: Role; credential: string };

async function countFailure(username: string) {
  try {
    const fails = await redis.incr(userFailKey(username));
    if (fails === 1) await redis.expire(userFailKey(username), USER_FAIL_TTL);
  } catch {
    // Redis down: the login still fails, only the count is lost.
  }
}

/** Everything is checked: open the session, set the cookie and go to the role's first page. */
async function openSession(login: Login, ip: string, how: string): Promise<never> {
  let token: string;
  try {
    await redis.del(getRateLimitKey(ip), userFailKey(login.username)).catch(() => {});
    token = generateToken();
    await redis.setex(getSessionKey(token), ALIVE_TTL, sealSession(token, login.userId, login.credential));
    await redis.setex(getActiveKey(token), IDLE_TTL, "1");
    // "unknown" is every visitor without an address, not a place.
    if (ip !== "unknown") await redis.setex(knownIpKey(login.username, ip), KNOWN_IP_TTL, "1").catch(() => {});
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

  await logActivity("tim", "login", `dari IP ${ip}${how}`, null, { id: login.userId, name: login.name, role: login.role });
  redirect(homeFor(login.role));
}

/** The login waiting for its code, from the short-lived cookie; null = none (or expired). */
async function pendingLogin(): Promise<{ token: string; login: Login } | null> {
  const token = (await cookies()).get(SECOND_STEP_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const s = readSession(await redis.get(secondStepKey(token)));
  if (!s) return null;
  let login: Login;
  if (s.userId === null) {
    const { ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_USERNAME || !ADMIN_PASSWORD) return null;
    login = { userId: null, username: ADMIN_USERNAME, name: ADMIN_USERNAME, role: "admin", credential: ownerCredential() };
  } else {
    const u = await prisma.adminUser.findUnique({ where: { id: s.userId } });
    if (!u?.isActive) return null;
    login = { userId: u.id, username: u.username, name: u.name, role: isRole(u.role) ? u.role : "produksi", credential: u.passwordHash };
  }
  return verifySession(token, s, secondStepCredential(login.credential)) ? { token, login } : null;
}

/** For the login page: ask for the code instead of the password. */
export async function isSecondStep(): Promise<boolean> {
  return Boolean(await pendingLogin().catch(() => null));
}

export async function cancelSecondStep() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SECOND_STEP_COOKIE)?.value;
  if (token) await redis.del(secondStepKey(token), secondStepTriesKey(token)).catch(() => {});
  cookieStore.delete(SECOND_STEP_COOKIE);
  redirect("/admin/login");
}

export async function secondStepAction(formData: FormData) {
  const pending = await pendingLogin();
  if (!pending) redirect("/admin/login?idle=1");
  const { token, login } = pending;
  const ip = clientIp(await headers());
  // Counted before checking, so many requests at once cannot get extra guesses. The password has
  // to be typed again after that, which counts for the limits per IP and per account.
  const tries = await redis.incr(secondStepTriesKey(token));
  if (tries === 1) await redis.expire(secondStepTriesKey(token), SECOND_STEP_TTL);
  const passed = tries <= MAX_SECOND_STEP_TRIES ? await checkSecondStep(login.userId, String(formData.get("code") ?? "")) : null;
  if (!passed) {
    await countFailure(login.username);
    await logActivity("tim", "login gagal", `kode 2 langkah salah dari IP ${ip}`, null, { id: login.userId, name: login.name, role: login.role });
    if (tries >= MAX_SECOND_STEP_TRIES) {
      await redis.del(secondStepKey(token));
      redirect("/admin/login?error=code");
    }
    redirect("/admin/login?error=1");
  }
  await redis.del(secondStepKey(token), secondStepTriesKey(token));
  (await cookies()).delete(SECOND_STEP_COOKIE);
  await openSession(login, ip, passed === "recovery" ? " · memakai kode cadangan" : " · 2 langkah");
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
    if (username && Number(await redis.get(userFailKey(username))) >= MAX_USER_FAILS && !(await redis.exists(knownIpKey(username, ip)))) {
      const ttl = await redis.ttl(userFailKey(username));
      redirect(`/admin/login?error=rate&ttl=${ttl}`);
    }
  } catch (err) {
    if ((err as Error & { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw err;
    console.error("[auth] rate limit check failed, skipping:", err);
  }

  let login: Login | null = null;

  // Evaluate both so the response time doesn't reveal which one was wrong.
  const ownerUser = safeEqual(username, process.env.ADMIN_USERNAME);
  const ownerPass = safeEqual(password, process.env.ADMIN_PASSWORD);
  if (ownerUser && ownerPass) {
    login = { userId: null, username, name: process.env.ADMIN_USERNAME || "Admin", role: "admin", credential: ownerCredential() };
  } else {
    const user = await prisma.adminUser.findUnique({ where: { username } }).catch(() => null);
    // An unknown username costs a hash as well, so the response time does not tell which exist.
    const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (user?.isActive && passwordOk) {
      login = { userId: user.id, username: user.username, name: user.name, role: isRole(user.role) ? user.role : "produksi", credential: user.passwordHash };
    }
  }

  if (!login) {
    if (username) await countFailure(username);
    await logActivity("tim", "login gagal", `username "${username.slice(0, 40)}" dari IP ${ip}`, null, { id: null, name: username.slice(0, 40) || "—", role: "—" });
    redirect("/admin/login?error=1");
  }

  if (!(await hasTwoFactor(login.userId))) await openSession(login, ip, "");

  // Two-step login: the password was right, the code comes next. The attempts counted above stay
  // until then, so a known password does not give endless tries at the code.
  const token = generateToken();
  try {
    await redis.setex(secondStepKey(token), SECOND_STEP_TTL, sealSession(token, login.userId, secondStepCredential(login.credential)));
  } catch (err) {
    console.error("[auth] failed to store the second step in Redis:", err);
    redirect("/admin/login?error=redis");
  }
  (await cookies()).set(SECOND_STEP_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SECOND_STEP_TTL,
    path: "/",
  });
  redirect("/admin/login");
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
 * IDLE_TTL activity marker. No activity for IDLE_TTL, or no open tab for ALIVE_TTL, ends it;
 * so does SESSION_MAX_HOURS since the login, however active.
 */
export async function keepAlive(active = true): Promise<boolean> {
  try {
    const token = (await cookies()).get(COOKIE_NAME)?.value;
    if (!token || token.length > 200) return false;
    const session = getSessionKey(token);
    if (!readSession(await redis.get(session))) {
      await redis.del(session, getActiveKey(token));
      return false;
    }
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

    const session = readSession(await redis.get(getSessionKey(token)));
    if (!session) return null;
    if (session.userId === null) {
      if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD || !verifySession(token, session, ownerCredential())) return null;
      return { id: null, name: process.env.ADMIN_USERNAME, role: "admin" };
    }

    const user = await prisma.adminUser.findUnique({ where: { id: session.userId } });
    if (!user?.isActive || !verifySession(token, session, user.passwordHash)) return null;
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
