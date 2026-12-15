// Stock other than packed products: raw materials, production output (bawang goreng curah,
// not packed yet) and packaging. Packed products keep using Product.stock (see stock.ts).
// Every change goes through moveMaterial so the stock and its history stay in step.

import { StockShortage } from "@/lib/stock-error";
// Type only: client components import this file, so the database client must not come along.
import type { prisma } from "@/lib/prisma";

export type MaterialKind = "bahan_baku" | "hasil_produksi" | "kemasan";

export const MATERIAL_KINDS: { value: MaterialKind; label: string; hint: string; units: string[] }[] = [
  { value: "bahan_baku", label: "Bahan Baku", hint: "bawang merah, minyak goreng, tepung, garam", units: ["kg", "liter", "gram", "pcs"] },
  { value: "hasil_produksi", label: "Hasil Produksi", hint: "satu per grade: Bawang goreng curah – Grade A / Grade B / Grade C", units: ["kg", "gram"] },
  { value: "kemasan", label: "Kemasan", hint: "pouch, toples, stiker, kardus, lakban, plastik rol (meter / kg)", units: ["pcs", "lembar", "roll", "meter", "kg", "pak", "dus"] },
];

export const isMaterialKind = (v: string): v is MaterialKind => MATERIAL_KINDS.some((k) => k.value === v);
export const kindLabel = (k: string) => MATERIAL_KINDS.find((x) => x.value === k)?.label ?? k;

/** Units offered in the cash book form (free text is allowed too). */
export const COMMON_UNITS = ["kg", "gram", "liter", "pcs", "pak", "dus", "lembar", "roll", "meter", "karung", "ikat", "tabung", "hari", "orang", "kali"];

/** Why a material's stock changed. */
export const MOVEMENT_REASONS: Record<string, string> = {
  beli: "Beli (dari Kas)",
  masuk: "Masuk",
  pakai: "Dipakai / keluar",
  opname: "Hitung fisik",
  awal: "Stok awal",
  goreng: "Produksi goreng",
  kemas: "Dikemas (PO)",
};

/** Quantities are kept to 3 decimals (grams in kg, ml in liters). */
export const roundQty = (n: number) => Math.round(n * 1000) / 1000;

export const formatQty = (n: number) => roundQty(n).toLocaleString("id-ID", { maximumFractionDigits: 3 });

/** Accepts "2.5" and "2,5". Returns NaN for anything else. */
export function parseQty(value: FormDataEntryValue | null): number {
  const s = String(value ?? "").trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return roundQty(Number(s));
}

export const MAX_QTY = 10_000_000;

/**
 * Smallest unit used in packing recipes: stock stays in kg / liter, but one piece is typed in
 * grams / ml (100 gr per pouch, not 0,1 kg). factor = small units per stock unit.
 */
const SMALL_UNITS: Record<string, { unit: string; factor: number }> = {
  kg: { unit: "gr", factor: 1000 },
  liter: { unit: "ml", factor: 1000 },
  l: { unit: "ml", factor: 1000 },
  // Plastic on a roll cut into one bag per piece: bought in meters, a recipe in cm.
  meter: { unit: "cm", factor: 100 },
  m: { unit: "cm", factor: 100 },
};
export const smallUnit = (unit: string) => SMALL_UNITS[unit.trim().toLowerCase()] ?? { unit, factor: 1 };

/**
 * Quantity as people read it: purchases (bahan baku, kemasan) in the stock unit (kg, liter, pcs),
 * production output (hasil produksi: curah per grade) in the small unit (gr, ml).
 */
export function showQty(quantity: number, unit: string, kind?: string) {
  if (kind !== "hasil_produksi") return `${formatQty(quantity)} ${unit}`;
  const s = smallUnit(unit);
  return `${formatQty(quantity * s.factor)} ${s.unit}`;
}

/** Usual frying yield: 4 kg bawang merah → 1 kg bawang goreng curah. */
export const FRY_YIELD = 0.25;

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type Movement = {
  materialId: string;
  quantity: number; // + in, - out
  reason: string;
  date: Date;
  refType?: string;
  refId?: string;
  note?: string | null;
  createdBy?: string | null;
  /** Value per unit when the stock-in has no purchase behind it (stok awal). */
  unitCost?: number | null;
};

/**
 * Record the movement and change the stock, inside the caller's transaction. Taking out more
 * than is in stock throws StockShortage (the transaction rolls back): empty stock cannot be used.
 */
export async function moveMaterial(tx: Tx, m: Movement) {
  const quantity = roundQty(m.quantity);
  if (!quantity) return;
  if (quantity < 0) {
    const { count } = await tx.material.updateMany({
      where: { id: m.materialId, stock: { gte: -quantity - 1e-9 } },
      data: { stock: { increment: quantity } },
    });
    if (!count) {
      const mat = await tx.material.findUnique({ where: { id: m.materialId }, select: { name: true, unit: true, stock: true } });
      throw new StockShortage(
        `Stok ${mat?.name ?? "bahan"} tidak cukup: butuh ${formatQty(-quantity)} ${mat?.unit ?? ""}, stok ${formatQty(Math.max(mat?.stock ?? 0, 0))} ${mat?.unit ?? ""}.`,
      );
    }
    await tx.materialMovement.create({
      data: {
        materialId: m.materialId,
        quantity,
        reason: m.reason,
        date: m.date,
        refType: m.refType ?? null,
        refId: m.refId ?? null,
        note: m.note ?? null,
        createdBy: m.createdBy ?? null,
        unitCost: m.unitCost ?? null,
      },
    });
    return;
  }
  await tx.materialMovement.create({
    data: {
      materialId: m.materialId,
      quantity,
      reason: m.reason,
      date: m.date,
      refType: m.refType ?? null,
      refId: m.refId ?? null,
      note: m.note ?? null,
      createdBy: m.createdBy ?? null,
      unitCost: m.unitCost ?? null,
    },
  });
  await tx.material.updateMany({ where: { id: m.materialId }, data: { stock: { increment: quantity } } });
}

/**
 * Undo every movement caused by one thing (a purchase, a frying batch, a PO). Stock that came in
 * and has since been used cannot be taken back out: StockShortage, the transaction rolls back.
 */
export async function reverseMovements(tx: Tx, refType: string, refId: string) {
  const rows = await tx.materialMovement.findMany({ where: { refType, refId } });
  for (const r of rows) {
    const { count } = await tx.material.updateMany({
      where: { id: r.materialId, ...(r.quantity > 0 ? { stock: { gte: r.quantity - 1e-9 } } : {}) },
      data: { stock: { decrement: r.quantity } },
    });
    if (!count && r.quantity > 0) {
      const mat = await tx.material.findUnique({ where: { id: r.materialId }, select: { name: true, unit: true, stock: true } });
      throw new StockShortage(
        `Tidak bisa dibatalkan: ${mat?.name ?? "bahan"} sudah terpakai (stok ${formatQty(Math.max(mat?.stock ?? 0, 0))} ${mat?.unit ?? ""}, perlu dikurangi ${formatQty(r.quantity)}). Koreksi lewat Stock Opname.`,
      );
    }
  }
  await tx.materialMovement.deleteMany({ where: { refType, refId } });
}

/** "50 kg × Rp 30.000" for the cash book, or "" when the entry has no unit breakdown. */
export function unitLabel(e: { quantity: number | null; unit: string | null; unitPrice: number | null }) {
  if (e.quantity == null || !e.unit) return "";
  const price = e.unitPrice != null ? ` × Rp ${e.unitPrice.toLocaleString("id-ID")}` : "";
  return `${formatQty(e.quantity)} ${e.unit}${price}`;
}
