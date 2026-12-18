"use server";

import { randomUUID } from "node:crypto";
import { isStockShortage, takeBackProductStock } from "@/lib/stock";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { isMaterialKind, kindLabel, moveMaterial, parseQty, reverseMovements } from "@/lib/materials";
import { startOf, toWibDate } from "@/lib/period";
import type { FormResult } from "@/actions/materials";
import { PAKET_CATEGORY } from "@/lib/paket";

export type OpeningItem = { id: string; name: string; unit: string; quantity: number; unitCost: number };

const isScope = (v: string) => v === "produk" || isMaterialKind(v);
const scopeLabel = (scope: string) => (scope === "produk" ? "Produk Jadi" : kindLabel(scope));

function refresh() {
  revalidatePath("/admin/stock");
  revalidatePath("/admin/stock/awal");
  revalidatePath("/admin/neraca");
  revalidatePath("/admin/production");
  revalidatePath("/admin/pos");
}

/** Items for one scope with their stock now and a suggested value per unit (HPP / latest price). */
export async function getOpeningSheet(scope: string) {
  await requireAdmin();
  if (scope === "produk") {
    const [products, costs] = await Promise.all([
      prisma.product.findMany({
        where: { OR: [{ isActive: true }, { showInPos: true }, { category: PAKET_CATEGORY }] },
        select: { id: true, nameId: true, stock: true },
        orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
      }),
      prisma.productCost.findMany(),
    ]);
    const cost = new Map(costs.map((c) => [c.productId, c.costPrice]));
    return products.map((p) => ({ id: p.id, name: p.nameId, unit: "pcs", stock: p.stock, suggested: cost.get(p.id) ?? null }));
  }
  const [materials, priced] = await Promise.all([
    prisma.material.findMany({ where: { kind: scope, isActive: true }, orderBy: { name: "asc" } }),
    prisma.cashEntry.findMany({
      where: { materialId: { not: null }, unitPrice: { not: null } },
      select: { materialId: true, unitPrice: true },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
  ]);
  const last = new Map<string, number>();
  for (const p of priced) if (!last.has(p.materialId!)) last.set(p.materialId!, p.unitPrice!);
  return materials.map((m) => ({ id: m.id, name: m.name, unit: m.unit, stock: m.stock, suggested: last.get(m.id) ?? null }));
}

/**
 * Save opening stock: each row with a quantity is added to stock with its value per unit.
 * No cash moves; the total value is owner's capital in the Neraca.
 */
export async function saveOpening(scope: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  if (!isScope(scope)) return { ok: false, message: "Jenis stok tidak dikenal." };
  const ids = formData.getAll("itemId").map(String);
  const qtys = formData.getAll("quantity").map((v) => String(v).trim());
  const costs = formData.getAll("unitCost").map((v) => String(v).replace(/\D/g, ""));
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;

  const rows = new Map<string, { quantity: number; unitCost: number }>();
  for (let i = 0; i < ids.length; i++) {
    if (!ids[i] || qtys[i] === "") continue;
    const quantity = scope === "produk" ? Math.round(Number(qtys[i])) : parseQty(qtys[i]);
    if (!Number.isFinite(quantity) || quantity < 0 || quantity > 10_000_000) return { ok: false, message: "Ada jumlah yang tidak valid." };
    if (quantity === 0) continue;
    const unitCost = Number(costs[i]);
    if (!costs[i] || !Number.isFinite(unitCost) || unitCost <= 0 || unitCost > 1_000_000_000)
      return { ok: false, message: "Isi harga per satuan untuk setiap barang yang diisi jumlahnya." };
    rows.set(ids[i], { quantity, unitCost });
  }
  if (rows.size === 0) return { ok: false, message: "Isi jumlah minimal satu barang." };

  const id = randomUUID();
  const date = startOf(toWibDate(new Date()));
  const items: OpeningItem[] = [];
  await prisma.$transaction(async (tx) => {
    if (scope === "produk") {
      const products = await tx.product.findMany({ where: { id: { in: [...rows.keys()] } }, select: { id: true, nameId: true } });
      for (const p of products) {
        const r = rows.get(p.id)!;
        items.push({ id: p.id, name: p.nameId, unit: "pcs", ...r });
        await tx.product.update({ where: { id: p.id }, data: { stock: { increment: r.quantity } } });
        await tx.productCost.upsert({ where: { productId: p.id }, update: { costPrice: r.unitCost }, create: { productId: p.id, costPrice: r.unitCost } });
      }
    } else {
      const materials = await tx.material.findMany({ where: { id: { in: [...rows.keys()] }, kind: scope } });
      for (const m of materials) {
        const r = rows.get(m.id)!;
        items.push({ id: m.id, name: m.name, unit: m.unit, ...r });
        await moveMaterial(tx, {
          materialId: m.id,
          quantity: r.quantity,
          reason: "awal",
          refType: "awal",
          refId: id,
          date,
          note,
          createdBy: user.name,
          unitCost: r.unitCost,
        });
      }
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    const totalValue = Math.round(items.reduce((s, i) => s + i.quantity * i.unitCost, 0));
    await tx.stockOpening.create({ data: { id, scope, date, note, items, totalValue, createdBy: user.name } });
  });
  refresh();
  const total = Math.round(items.reduce((s, i) => s + i.quantity * i.unitCost, 0));
  await logActivity("stok", "stok awal", `${scopeLabel(scope)}: ${items.length} barang senilai ${formatIDR(total)}`, id, user);
  return { ok: true, message: `Stok awal ${scopeLabel(scope)} tersimpan: ${items.length} barang senilai ${formatIDR(total)} (masuk Modal di Neraca).` };
}

export async function getOpenings() {
  await requireAdmin();
  return prisma.stockOpening.findMany({ orderBy: { createdAt: "desc" } });
}

/** Undo opening stock: the stock it added comes back out. */
export async function deleteOpening(id: string): Promise<string | void> {
  await requireAdmin();
  let op;
  try {
    op = await prisma.$transaction(async (tx) => {
      const op = await tx.stockOpening.findUnique({ where: { id } });
      if (!op) return null;
      if (op.scope === "produk") {
        for (const i of op.items as OpeningItem[]) await takeBackProductStock(tx, i.id, i.quantity);
      } else {
        await reverseMovements(tx, "awal", id);
      }
      await tx.stockOpening.delete({ where: { id } });
      return op;
    });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  refresh();
  if (op) await logActivity("stok", "batal stok awal", `${scopeLabel(op.scope)} senilai ${formatIDR(op.totalValue)} (stok dikurangi lagi)`, id);
}
