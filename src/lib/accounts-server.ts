// Server-only account helpers (no auth checks: callers check permissions themselves).

import { prisma } from "@/lib/prisma";
import { ROUTES, routeFor, routeSettingKey, type Route } from "@/lib/accounts";

type Db = Pick<typeof prisma, "siteSettings">;

/** route → account id (only routes that have an account set). */
export async function getAccountDefaults(db: Db = prisma): Promise<Partial<Record<Route, string>>> {
  const rows = await db.siteSettings.findMany({ where: { key: { in: ROUTES.map((r) => routeSettingKey(r.value)) } } });
  const map: Partial<Record<Route, string>> = {};
  for (const r of ROUTES) {
    const v = rows.find((row) => row.key === routeSettingKey(r.value))?.value;
    if (v) map[r.value] = v;
  }
  return map;
}

/** Account a new order payment lands in, or null when that route has no account yet. */
export async function accountForPayment(db: Db, channel: string, method?: string | null): Promise<string | null> {
  const defaults = await getAccountDefaults(db);
  return defaults[routeFor(channel, method)] ?? null;
}
