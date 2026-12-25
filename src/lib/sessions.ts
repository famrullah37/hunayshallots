// End every open login of one team member: after the admin resets their password or deactivates
// the account, a session opened with the old password must not stay usable. Sessions live in
// Redis as session:admin:<hash of the token> = signed value (see @/lib/session-token).

import { redis } from "@/lib/redis";
import { sessionPrefix } from "@/lib/session-token";

export async function endUserSessions(userId: string): Promise<number> {
  const prefix = sessionPrefix(userId);
  let cursor = "0";
  let ended = 0;
  try {
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", "session:admin:*", "COUNT", 200);
      cursor = next;
      if (keys.length) {
        const values = await redis.mget(...keys);
        for (let i = 0; i < keys.length; i++) {
          if (!values[i]?.startsWith(prefix)) continue;
          const id = keys[i].slice("session:admin:".length);
          await redis.del(keys[i], `session:admin-active:${id}`);
          ended++;
        }
      }
    } while (cursor !== "0");
  } catch (err) {
    console.error("[sessions] could not end sessions:", err);
  }
  return ended;
}
