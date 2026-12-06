// Go-live date: before it the app runs in trial mode (reports show everything, banner on top);
// from that day on, the financial reports (Kas, Laba Rugi, Neraca, Penjualan) only count
// transactions on or after it, so trial data can never mix into the real books.

import { prisma } from "@/lib/prisma";
import { isDate, startOf, toWibDate } from "@/lib/period";

export const DEFAULT_GO_LIVE = "2027-01-01";
export const GO_LIVE_KEY = "go_live_date";
export const TRIAL_RESET_KEY = "trial_reset_at";

export type GoLive = { date: string; start: Date; live: boolean; resetAt: string | null };

export async function getGoLive(): Promise<GoLive> {
  const rows = await prisma.siteSettings
    .findMany({ where: { key: { in: [GO_LIVE_KEY, TRIAL_RESET_KEY] } } })
    .catch(() => []);
  const raw = rows.find((r) => r.key === GO_LIVE_KEY)?.value;
  const date = raw && isDate(raw) ? raw : DEFAULT_GO_LIVE;
  return {
    date,
    start: startOf(date),
    live: toWibDate(new Date()) >= date,
    resetAt: rows.find((r) => r.key === TRIAL_RESET_KEY)?.value ?? null,
  };
}

/** First moment the reports count: the go-live day once it has come, otherwise null (trial). */
export async function reportStart(): Promise<Date | null> {
  const g = await getGoLive();
  return g.live ? g.start : null;
}

/** The later of `d` and the report start. */
export const clampStart = (d: Date, from: Date | null) => (from && from > d ? from : d);
