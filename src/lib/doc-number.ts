// Readable document numbers (PJ-261215-01, PS-…, INV-…, HS-…) that never repeat. Server only.
//
// Those tables have no unique constraint on the number on purpose (adding one to an existing table
// makes `prisma db push` in start.sh wait for a data-loss confirmation). So the number is picked and
// the row saved inside one transaction that holds a Postgres advisory lock for that prefix: two
// saves at the same moment wait for each other instead of both taking the same number.

import { prisma } from "@/lib/prisma";
import { toWibDate } from "@/lib/period";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** "PJ" → "PJ-261215-" (today in WIB). */
export const dayPrefix = (code: string) => `${code}-${toWibDate(new Date()).slice(2).replaceAll("-", "")}-`;

/**
 * Next free number for today's prefix, e.g. PJ-261215-03. Call inside a transaction and create the
 * row in that same transaction (the lock is held until it ends). `taken` lists the numbers already
 * used with this prefix; the highest one + 1 is used, so a deleted row never brings a number back.
 */
export async function nextDocNumber(tx: Tx, code: string, taken: (tx: Tx, prefix: string) => Promise<(string | null)[]>): Promise<string> {
  const prefix = dayPrefix(code);
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`docnumber:${prefix}`}))) AS l`;
  const used = (await taken(tx, prefix))
    .map((n) => Number(String(n ?? "").slice(prefix.length)))
    .filter((n) => Number.isInteger(n) && n > 0);
  return `${prefix}${String((used.length ? Math.max(...used) : 0) + 1).padStart(2, "0")}`;
}
