"use server";

import { clampStart, reportStart } from "@/lib/golive";
import { isStockShortage, takeBackProductStock } from "@/lib/stock";
import { logActivity } from "@/lib/activity";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { isMaterialKind, kindLabel, moveMaterial, parseQty, reverseMovements, roundQty, smallUnit } from "@/lib/materials";
import { startOf, toWibDate } from "@/lib/period";
import type { FormResult } from "@/actions/materials";
import { PAKET_CATEGORY } from "@/lib/paket";

export type OpnameScope = "produk" | "bahan_baku" | "hasil_produksi" | "kemasan";
export type OpnameItem = {
  id: string;
  name: string;
  unit: string;
  system: number;
  counted: number;
  diff: number;
  unitValue: number | null;
  /** Why this item differs, e.g. "2 pecah". */
  note?: string | null;
};

const isScope = (v: string): v is OpnameScope => v === "produk" || isMaterialKind(v);
const scopeLabel = (scope: string) => (scope === "produk" ? "Produk Jadi" : kindLabel(scope));

function refresh() {
  revalidatePath("/admin/stock");
  revalidatePath("/admin/stock/opname");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/neraca");
  revalidatePath("/admin");
}

/** What one unit is worth: HPP for products, latest purchase price for materials. Admin only. */
async function unitValues(scope: OpnameScope, ids: string[]): Promise<Map<string, number>> {
  if (scope === "produk") {
    const rows = await prisma.productCost.findMany({ where: { productId: { in: ids } } });
    return new Map(rows.map((r) => [r.productId, r.costPrice]));
  }
  const rows = await prisma.cashEntry.findMany({
    where: { materialId: { in: ids }, unitPrice: { not: null } },
    select: { materialId: true, unitPrice: true },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  const map = new Map<string, number>();
  for (const r of rows) if (!map.has(r.materialId!)) map.set(r.materialId!, r.unitPrice!);
  return map;
}

/** Items to count for one scope: active ones, plus inactive ones that still have stock. */
export async function getOpnameSheet(scope: OpnameScope) {
  await requirePermission("editStock");
  if (scope === "produk") {
    const products = await prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }, { stock: { not: 0 } }, { category: PAKET_CATEGORY }] },
      select: { id: true, nameId: true, stock: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    });
    return products.map((p) => ({ id: p.id, name: p.nameId, unit: "pcs", stock: p.stock }));
  }
  const materials = await prisma.material.findMany({
    where: { kind: scope, OR: [{ isActive: true }, { stock: { not: 0 } }] },
    orderBy: { name: "asc" },
  });
  // Production output is counted in the small unit (gr), purchases in the stock unit (kg, pcs).
  return materials.map((m) => {
    const s = scope === "hasil_produksi" ? smallUnit(m.unit) : { unit: m.unit, factor: 1 };
    return { id: m.id, name: m.name, unit: s.unit, stock: roundQty(m.stock * s.factor) };
  });
}

/**
 * Save a stock take. Only rows with a counted amount are taken; stock is set to that amount
 * (the difference is worked out against the stock at save time, so sales in between are fine).
 */
export async function saveOpname(scope: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("editStock");
  if (!isScope(scope)) return { ok: false, message: "Jenis stok tidak dikenal." };
  const ids = formData.getAll("itemId").map(String);
  const counts = formData.getAll("counted").map((v) => String(v).trim());
  const itemNotes = formData.getAll("itemNote").map((v) => String(v).trim().slice(0, 200));
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;

  const counted = new Map<string, number>();
  const notes = new Map<string, string>();
  for (let i = 0; i < ids.length; i++) {
    if (!ids[i] || counts[i] === "") continue;
    const q = scope === "produk" ? Math.round(Number(counts[i])) : parseQty(counts[i]);
    if (!Number.isFinite(q) || q < 0 || q > 10_000_000) return { ok: false, message: "Ada jumlah hitung fisik yang tidak valid." };
    counted.set(ids[i], q);
    if (itemNotes[i]) notes.set(ids[i], itemNotes[i]);
  }
  if (counted.size === 0) return { ok: false, message: "Isi minimal satu hasil hitung fisik." };

  const values = await unitValues(scope, [...counted.keys()]);
  const id = randomUUID();
  const date = startOf(toWibDate(new Date()));
  const items: OpnameItem[] = [];

  await prisma.$transaction(async (tx) => {
    if (scope === "produk") {
      const products = await tx.product.findMany({ where: { id: { in: [...counted.keys()] } }, select: { id: true, nameId: true, stock: true } });
      for (const p of products) {
        const c = counted.get(p.id)!;
        items.push({ id: p.id, name: p.nameId, unit: "pcs", system: p.stock, counted: c, diff: c - p.stock, unitValue: values.get(p.id) ?? null, note: notes.get(p.id) ?? null });
        if (c !== p.stock) await tx.product.update({ where: { id: p.id }, data: { stock: c } });
      }
    } else {
      const materials = await tx.material.findMany({ where: { id: { in: [...counted.keys()] }, kind: scope } });
      for (const m of materials) {
        // Hasil produksi was counted in gr: convert to the stock unit (kg) for the movement.
        const factor = scope === "hasil_produksi" ? smallUnit(m.unit).factor : 1;
        const c = counted.get(m.id)! / factor;
        const diff = roundQty(c - m.stock);
        const itemNote = notes.get(m.id) ?? null;
        const value = values.get(m.id);
        // History in the unit it was counted in (gr for curah); value per that unit.
        items.push({
          id: m.id,
          name: m.name,
          unit: factor > 1 ? smallUnit(m.unit).unit : m.unit,
          system: roundQty(m.stock * factor),
          counted: roundQty(c * factor),
          diff: roundQty(diff * factor),
          unitValue: value == null ? null : value / factor,
          note: itemNote,
        });
        await moveMaterial(tx, {
          materialId: m.id,
          quantity: diff,
          reason: "opname",
          refType: "opname",
          refId: id,
          date,
          note: [itemNote, note].filter(Boolean).join(" · ") || null,
          createdBy: user.name,
        });
      }
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    const totalValue = Math.round(items.reduce((s, i) => s + i.diff * (i.unitValue ?? 0), 0));
    await tx.stockOpname.create({ data: { id, scope, date, note, items, totalValue, createdBy: user.name } });
  });
  refresh();

  const off = items.filter((i) => i.diff !== 0);
  await logActivity(
    "opname",
    "simpan opname",
    `${scopeLabel(scope)}: ${items.length} dihitung, ${off.length} selisih${off.length ? ` (${off.slice(0, 8).map((i) => `${i.name} ${i.diff > 0 ? "+" : ""}${i.diff}${i.note ? ` (${i.note})` : ""}`).join(", ")})` : ""}`,
    id,
    user,
  );
  return {
    ok: true,
    message: `Stock opname ${scopeLabel(scope)} tersimpan: ${items.length} barang dihitung, ${
      off.length ? `${off.length} selisih, stok sudah disesuaikan` : "semua cocok"
    }.`,
  };
}

/** Latest stock takes, newest first. Values are only returned to the admin. */
export async function getOpnames(take = 20) {
  const user = await requirePermission("editStock");
  const rows = await prisma.stockOpname.findMany({ orderBy: { createdAt: "desc" }, take });
  const isAdmin = user.role === "admin";
  return rows.map((r) => ({
    ...r,
    items: (r.items as OpnameItem[]).map((i) => (isAdmin ? i : { ...i, unitValue: null })),
    totalValue: isAdmin ? r.totalValue : null,
  }));
}

/** Undo a stock take: stock goes back by the differences it made. */
export async function deleteOpname(id: string): Promise<string | void> {
  await requireAdmin();
  let undone;
  try {
    undone = await prisma.$transaction(async (tx) => {
      const op = await tx.stockOpname.findUnique({ where: { id } });
      if (!op) return null;
      if (op.scope === "produk") {
        for (const i of op.items as OpnameItem[]) if (i.diff) await takeBackProductStock(tx, i.id, i.diff);
      } else {
        await reverseMovements(tx, "opname", id);
      }
      await tx.stockOpname.delete({ where: { id } });
      return op;
    });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  refresh();
  if (undone) await logActivity("opname", "batal opname", `${scopeLabel(undone.scope)} tanggal ${toWibDate(undone.date)} (stok dikembalikan)`, id);
}

/** Sum of stock take differences dated in [start, end), for Laba Rugi (negative = loss). */
export async function getOpnameValueBetween(start: Date, end: Date) {
  await requirePermission("viewFinance");
  const rows = await prisma.stockOpname.findMany({ where: { date: { gte: clampStart(start, await reportStart()), lt: end } }, select: { totalValue: true } });
  return rows.reduce((s, r) => s + r.totalValue, 0);
}
