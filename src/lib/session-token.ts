// Admin session values in Redis. The Redis server is shared with other apps, so what is stored
// there must be useless to whoever can read or write it: the key holds only a hash of the cookie
// token (reading it does not give a login), and the value is signed with a key from the server
// environment (writing one by hand does not either). Server only.
//
// Value: "v2:<user id | owner>:<login time, seconds>:<signature>". The signature also covers the
// credential, so a changed password ends the sessions opened with the old one.

import crypto from "crypto";
import { SESSION_MAX_HOURS } from "@/lib/idle";

const VERSION = "v2";
const OWNER = "owner";
const now = () => Math.floor(Date.now() / 1000);

/** Hash of the cookie token, used in the Redis key names. */
export const sessionId = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

function signature(token: string, who: string, issued: number, credential: string): string {
  // DATA_ENCRYPTION_KEY is set in production; DATABASE_URL (it holds a password) covers development.
  const secret = process.env.DATA_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL;
  if (!secret) throw new Error("DATA_ENCRYPTION_KEY belum diatur: sesi login tidak bisa ditandatangani.");
  const key = crypto.createHmac("sha256", secret).update("hunay-admin-session").digest();
  return crypto.createHmac("sha256", key).update(JSON.stringify([VERSION, token, who, issued, credential])).digest("hex");
}

/** `userId` null = the owner account from env. `credential` = what must not have changed since. */
export function sealSession(token: string, userId: string | null, credential: string): string {
  const who = userId ?? OWNER;
  const issued = now();
  return `${VERSION}:${who}:${issued}:${signature(token, who, issued, credential)}`;
}

export type SessionValue = { userId: string | null; issued: number; mac: string };

/** Parse a stored value; null when malformed or older than SESSION_MAX_HOURS. Not yet verified. */
export function readSession(value: string | null): SessionValue | null {
  const m = value?.match(/^v2:([A-Za-z0-9_-]+):(\d{1,12}):([0-9a-f]{64})$/);
  if (!m) return null;
  const issued = Number(m[2]);
  const age = now() - issued;
  if (age < -60 || age > SESSION_MAX_HOURS * 3600) return null;
  return { userId: m[1] === OWNER ? null : m[1], issued, mac: m[3] };
}

export function verifySession(token: string, s: SessionValue, credential: string): boolean {
  const expected = Buffer.from(signature(token, s.userId ?? OWNER, s.issued, credential), "hex");
  const given = Buffer.from(s.mac, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** Start of the stored values of one team member. */
export const sessionPrefix = (userId: string) => `${VERSION}:${userId}:`;
