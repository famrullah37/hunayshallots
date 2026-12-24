import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatItemCode, materialCodePrefix, productCodePrefix } from "@/lib/item-code";

type Tx = Prisma.TransactionClient;
type Table = "product" | "material";

/** One code at a time per table (two saves at once cannot take the same number). */
async function lock(tx: Tx, table: Table) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"item-code:" + table}))`;
}

async function codesWith(tx: Tx, table: Table, prefix: string) {
  const where = { code: { startsWith: `${prefix}-` } };
  const rows =
    table === "product"
      ? await tx.product.findMany({ where, select: { code: true } })
      : await tx.material.findMany({ where, select: { code: true } });
  return rows.map((r) => r.code ?? "");
}

/** Next free number for this prefix: one above the highest "PREFIX-n" in use. */
async function nextCode(tx: Tx, table: Table, prefix: string) {
  let max = 0;
  for (const code of await codesWith(tx, table, prefix)) {
    const m = code.slice(prefix.length + 1).match(/^(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return formatItemCode(prefix, max + 1);
}

/** Is this code taken by another row (case ignored)? */
async function taken(tx: Tx, table: Table, code: string, exceptId?: string) {
  const where = { code: { equals: code, mode: "insensitive" as const }, ...(exceptId ? { id: { not: exceptId } } : {}) };
  const n = table === "product" ? await tx.product.count({ where }) : await tx.material.count({ where });
  return n > 0;
}

/**
 * The code to save, inside the caller's transaction (it takes the lock): the typed one when
 * free, else an error message; empty → the next number for the prefix.
 */
export async function resolveItemCode(
  tx: Tx,
  table: Table,
  typed: string,
  prefix: string,
  exceptId?: string,
): Promise<{ code: string } | { error: string }> {
  await lock(tx, table);
  if (!typed) return { code: await nextCode(tx, table, prefix) };
  if (await taken(tx, table, typed, exceptId)) return { error: `Kode ${typed} sudah dipakai barang lain.` };
  return { code: typed };
}

let filled = false;

/**
 * Give a code to every product and material that has none (the rows made before codes
 * existed). New and edited rows always get one, so after one pass this is a no-op.
 */
export async function ensureItemCodes() {
  if (filled) return;
  try {
    const [products, materials] = await Promise.all([
      prisma.product.findMany({ where: { code: null }, select: { id: true, category: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
      prisma.material.findMany({ where: { code: null }, select: { id: true, kind: true }, orderBy: { createdAt: "asc" } }),
    ]);
    if (products.length || materials.length) {
      await prisma.$transaction(async (tx) => {
        for (const p of products) {
          const r = await resolveItemCode(tx, "product", "", productCodePrefix(p.category));
          if ("code" in r) await tx.product.updateMany({ where: { id: p.id, code: null }, data: { code: r.code } });
        }
        for (const m of materials) {
          const r = await resolveItemCode(tx, "material", "", materialCodePrefix(m.kind));
          if ("code" in r) await tx.material.updateMany({ where: { id: m.id, code: null }, data: { code: r.code } });
        }
      });
    }
    filled = true;
  } catch (e) {
    console.error("[item-code] filling codes failed:", e);
  }
}
