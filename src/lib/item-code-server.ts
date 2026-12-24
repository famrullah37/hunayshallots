import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatItemCode, materialCodePrefix, productCodePrefix } from "@/lib/item-code";

type Tx = Prisma.TransactionClient;
type Table = "product" | "material";

// Kode barang is unique across products AND materials (case ignored): a scanned or typed code
// always points at one thing. There is no unique index (db push on an existing table would
// block start-up), so every save takes one shared lock and checks inside its transaction.

/** One code at a time for both tables (two saves at once cannot take the same code). */
async function lock(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('item-code'))`;
}

/** Every code in use (products and materials), upper case. */
async function allCodes(tx: Tx, prefix?: string) {
  const where = prefix ? { code: { startsWith: `${prefix}-`, mode: "insensitive" as const } } : { code: { not: null } };
  const [p, m] = await Promise.all([
    tx.product.findMany({ where, select: { code: true } }),
    tx.material.findMany({ where, select: { code: true } }),
  ]);
  return [...p, ...m].map((r) => (r.code ?? "").toUpperCase());
}

/** Next free number for this prefix: one above the highest "PREFIX-n" in use. */
async function nextCode(tx: Tx, prefix: string) {
  let max = 0;
  for (const code of await allCodes(tx, prefix)) {
    const m = code.slice(prefix.length + 1).match(/^(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return formatItemCode(prefix, max + 1);
}

/** Who already has this code (case ignored), other than the row being saved. */
async function holder(tx: Tx, code: string, table: Table, exceptId?: string): Promise<string | null> {
  const eq = { equals: code, mode: "insensitive" as const };
  const notMe = (t: Table) => (exceptId && t === table ? { id: { not: exceptId } } : {});
  const [p, m] = await Promise.all([
    tx.product.findFirst({ where: { code: eq, ...notMe("product") }, select: { nameId: true } }),
    tx.material.findFirst({ where: { code: eq, ...notMe("material") }, select: { name: true } }),
  ]);
  return p ? `produk ${p.nameId}` : m ? `bahan ${m.name}` : null;
}

/**
 * The code to save. Must run inside the transaction that also writes the row (it takes the
 * lock, so the check and the write cannot be overtaken): the typed one when free, else an
 * error; empty → the row's current code when editing, else the next number for the prefix.
 */
export async function resolveItemCode(
  tx: Tx,
  table: Table,
  typed: string,
  prefix: string,
  exceptId?: string,
): Promise<{ code: string } | { error: string }> {
  await lock(tx);
  if (!typed && exceptId) {
    // Clearing the field while editing keeps the code (it may be printed on labels and documents).
    const row =
      table === "product"
        ? await tx.product.findUnique({ where: { id: exceptId }, select: { code: true } })
        : await tx.material.findUnique({ where: { id: exceptId }, select: { code: true } });
    if (row?.code && !(await holder(tx, row.code, table, exceptId))) return { code: row.code };
  }
  if (!typed) return { code: await nextCode(tx, prefix) };
  const who = await holder(tx, typed, table, exceptId);
  if (who) return { error: `Kode ${typed} sudah dipakai ${who}. Pakai kode lain atau kosongkan supaya dibuat otomatis.` };
  return { code: typed };
}

let filled = false;

/**
 * Once per server start: give a code to every product and material without one (rows made
 * before codes existed), and renumber any code used twice (the oldest row keeps it).
 */
export async function ensureItemCodes() {
  if (filled) return;
  try {
    await prisma.$transaction(
      async (tx) => {
        await lock(tx);
        const [products, materials] = await Promise.all([
          tx.product.findMany({ select: { id: true, code: true, category: true }, orderBy: [{ createdAt: "asc" }] }),
          tx.material.findMany({ select: { id: true, code: true, kind: true }, orderBy: { createdAt: "asc" } }),
        ]);
        const seen = new Set<string>();
        const redo: { table: Table; id: string; prefix: string }[] = [];
        for (const r of [
          ...products.map((p) => ({ table: "product" as const, id: p.id, code: p.code, prefix: productCodePrefix(p.category) })),
          ...materials.map((m) => ({ table: "material" as const, id: m.id, code: m.code, prefix: materialCodePrefix(m.kind) })),
        ]) {
          const key = r.code?.toUpperCase();
          if (key && !seen.has(key)) seen.add(key);
          else redo.push(r);
        }
        for (const r of redo) {
          const code = await nextCode(tx, r.prefix);
          if (r.table === "product") await tx.product.update({ where: { id: r.id }, data: { code } });
          else await tx.material.update({ where: { id: r.id }, data: { code } });
        }
      },
      { timeout: 30_000 },
    );
    filled = true;
  } catch (e) {
    console.error("[item-code] filling codes failed:", e);
  }
}

/** Codes in use by every product and material except this product, upper case (form warning). */
export async function takenItemCodes(exceptProductId?: string): Promise<string[]> {
  const [p, m] = await Promise.all([
    prisma.product.findMany({ where: { code: { not: null }, ...(exceptProductId ? { id: { not: exceptProductId } } : {}) }, select: { code: true } }),
    prisma.material.findMany({ where: { code: { not: null } }, select: { code: true } }),
  ]);
  return [...new Set([...p, ...m].map((r) => r.code!.toUpperCase()))];
}

/** Codes used by more than one product or material (should be none), for a warning. */
export async function duplicateItemCodes(): Promise<Set<string>> {
  const codes = await allCodes(prisma as unknown as Tx);
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const c of codes) (seen.has(c) ? dup : seen).add(c);
  return dup;
}
