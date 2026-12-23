// End every open login of one team member: after the admin resets their password or deactivates
// the account, a session opened with the old password must not stay usable. Sessions live in
// Redis as session:admin:<token> = "user:<id>" (see src/actions/auth.ts).

import { redis } from "@/lib/redis";

export async function endUserSessions(userId: string): Promise<number> {
  const target = `user:${userId}`;
  let cursor = "0";
  let ended = 0;
  try {
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", "session:admin:*", "COUNT", 200);
      cursor = next;
      if (keys.length) {
        const values = await redis.mget(...keys);
        for (let i = 0; i < keys.length; i++) {
          if (values[i] !== target) continue;
          const token = keys[i].slice("session:admin:".length);
          await redis.del(keys[i], `session:admin-active:${token}`);
          ended++;
        }
      }
    } while (cursor !== "0");
  } catch (err) {
    console.error("[sessions] could not end sessions:", err);
  }
  return ended;
}
