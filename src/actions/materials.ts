"use server";

import { isStockShortage } from "@/lib/stock";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { MAX_QTY, formatQty, isMaterialKind, moveMaterial, parseQty, reverseMovements, roundQty } from "@/lib/materials";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { STAFF_BACKDATE_DAYS } from "@/lib/cash";
import { materialCodePrefix, normalizeItemCode } from "@/lib/item-code";
import { resolveItemCode } from "@/lib/item-code-server";

export type FormResult = { ok: boolean; message: string } | null;


function refresh() {
  revalidatePath("/admin/stock");
  revalidatePath("/admin/production");
  revalidatePath("/admin");
}

/** Active materials first, then by name. Pass a kind for one tab of the stock page. */
export async function getMaterials(kind?: string) {
  await requirePermission("viewStock");
  return prisma.material.findMany({
    where: kind ? { kind } : undefined,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });
}

/** Latest stock changes for the given materials, newest first. */
export async function getMaterialMovements(materialIds: string[], take = 50) {
  await requirePermission("viewStock");
  if (materialIds.length === 0) return [];
  return prisma.materialMovement.findMany({
    where: { materialId: { in: materialIds } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
  });
}

export type FifoBatch = { date: Date; quantity: number; remaining: number; vendor: string | null; unitPrice: number | null };

/**
 * What is left of each incoming batch, oldest first (FIFO: the oldest stock is used first).
 * Every stock-in movement is a batch; whatever went out came from the oldest ones, so the
 * current stock is covered by the newest batches. Purchases show their vendor and price.
 */
export async function getFifoBatches(materials: { id: string; stock: number }[]): Promise<Map<string, FifoBatch[]>> {
  await requirePermission("viewStock");
  const withStock = materials.filter((m) => m.stock > 0);
  const result = new Map<string, FifoBatch[]>();
  if (withStock.length === 0) return result;
  const incoming = await prisma.materialMovement.findMany({
    where: { materialId: { in: withStock.map((m) => m.id) }, quantity: { gt: 0 } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 2000,
  });
  const cashIds = incoming.filter((mv) => mv.refType === "cash" && mv.refId).map((mv) => mv.refId!);
  const purchases = new Map(
    (await prisma.cashEntry.findMany({ where: { id: { in: cashIds } }, select: { id: true, vendor: true, unitPrice: true } })).map((e) => [e.id, e]),
  );
  for (const m of withStock) {
    let left = m.stock;
    const batches: FifoBatch[] = [];
    for (const mv of incoming) {
      if (left <= 0) break;
      if (mv.materialId !== m.id) continue;
      const remaining = roundQty(Math.min(mv.quantity, left));
      left = roundQty(left - remaining);
      const p = mv.refType === "cash" && mv.refId ? purchases.get(mv.refId) : undefined;
      batches.push({
        date: mv.date,
        quantity: mv.quantity,
        remaining,
        vendor: p?.vendor ?? (mv.refType === "awal" ? "stok awal" : null),
        unitPrice: p?.unitPrice ?? (mv.unitCost != null ? Math.round(mv.unitCost) : null),
      });
    }
    result.set(m.id, batches.reverse());
  }
  return result;
}

/** Create a material, or update it when formData has an id. */
export async function saveMaterial(_prev: FormResult, formData: FormData): Promise<FormResult> {
  await requirePermission("manageMaterials");
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 100);
  const kind = String(formData.get("kind") ?? "");
  const unit = String(formData.get("unit") ?? "").trim().slice(0, 20);
  const minRaw = String(formData.get("minStock") ?? "").trim();
  const minStock = minRaw ? parseQty(minRaw) : 0;
  if (!name) return { ok: false, message: "Isi nama barangnya." };
  if (!isMaterialKind(kind)) return { ok: false, message: "Pilih jenisnya." };
  if (!unit) return { ok: false, message: "Isi satuannya (mis. kg, liter, pcs)." };
  if (!Number.isFinite(minStock) || minStock < 0 || minStock > MAX_QTY) return { ok: false, message: "Batas stok minimum tidak valid." };
  // Bumbu added while packing: offered in packing recipes, left out of Catat Goreng.
  const usedInPacking = kind === "bahan_baku" ? formData.get("usedInPacking") === "1" : null;

  if (!id) {
    const dup = await prisma.material.findFirst({ where: { kind, name: { equals: name, mode: "insensitive" } } });
    if (dup) return { ok: false, message: `"${name}" sudah ada.` };
  }
  // Kode barang: the typed one when free, else the next number for the kind (BB / HP / KM).
  const saved = await prisma.$transaction(async (tx) => {
    const r = await resolveItemCode(tx, "material", normalizeItemCode(formData.get("code")), materialCodePrefix(kind), id || undefined);
    if ("error" in r) return r;
    if (id) await tx.material.updateMany({ where: { id }, data: { name, kind, unit, minStock, usedInPacking, code: r.code } });
    else await tx.material.create({ data: { name, kind, unit, minStock, usedInPacking, code: r.code } });
    return r;
  });
  if ("error" in saved) return { ok: false, message: saved.error };
  refresh();
  await logActivity("stok", id ? "ubah bahan" : "tambah bahan", `${name} (${kind}, ${unit}${usedInPacking ? ", dipakai saat kemas" : ""})`, id || null);
  return { ok: true, message: id ? `Tersimpan: ${saved.code} ${name}` : `Ditambahkan: ${saved.code} ${name} (${unit})` };
}

export async function setMaterialActive(id: string, isActive: boolean) {
  await requirePermission("manageMaterials");
  await prisma.material.updateMany({ where: { id }, data: { isActive } });
  refresh();
  await logActivity("stok", isActive ? "aktifkan bahan" : "nonaktifkan bahan", (await prisma.material.findUnique({ where: { id }, select: { name: true } }))?.name ?? id, id);
}

/**
 * Frying batch: raw materials used (bahan baku, e.g. bawang merah + minyak) turn into
 * production output (bawang goreng curah). All rows share one refId so the batch can be
 * deleted as a whole.
 */
export async function recordFryingBatch(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("workProduction");
  // One batch can give several grades (Grade A / B / C): one output row per hasil produksi.
  const outputIds = formData.getAll("outputId").map(String);
  const outputQtys = formData.getAll("outputQty").map((v) => (String(v).trim() ? parseQty(v) : 0));
  const date = String(formData.get("date") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  const inputIds = formData.getAll("inputId").map(String);
  const inputQtys = formData.getAll("inputQty").map((v) => parseQty(v));

  const today = toWibDate(new Date());
  if (!isDate(date) || date > today) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  if (user.role !== "admin" && date < addDays(today, -STAFF_BACKDATE_DAYS))
    return { ok: false, message: `Tanggal paling lama ${STAFF_BACKDATE_DAYS} hari yang lalu. Hubungi admin untuk yang lebih lama.` };

  const outs = new Map<string, number>();
  for (let i = 0; i < outputIds.length; i++) {
    const q = outputQtys[i];
    if (!outputIds[i] || !Number.isFinite(q) || q <= 0) continue;
    if (q > MAX_QTY) return { ok: false, message: "Berat hasil terlalu besar." };
    outs.set(outputIds[i], roundQty((outs.get(outputIds[i]) ?? 0) + q));
  }
  if (outs.size === 0) return { ok: false, message: "Isi berat hasil gorengnya (minimal satu grade)." };
  const outputs = await prisma.material.findMany({ where: { id: { in: [...outs.keys()] }, kind: "hasil_produksi" } });
  if (outputs.length !== outs.size) return { ok: false, message: "Ada hasil produksi yang tidak dikenal." };

  const inputs = new Map<string, number>();
  for (let i = 0; i < inputIds.length; i++) {
    const q = inputQtys[i];
    if (!inputIds[i] || !Number.isFinite(q) || q <= 0) continue;
    if (q > MAX_QTY) return { ok: false, message: "Jumlah bahan terlalu besar." };
    inputs.set(inputIds[i], roundQty((inputs.get(inputIds[i]) ?? 0) + q));
  }
  if (inputs.size === 0) return { ok: false, message: "Isi minimal satu bahan baku yang dipakai." };
  const materials = await prisma.material.findMany({ where: { id: { in: [...inputs.keys()] }, kind: "bahan_baku" } });
  if (materials.length !== inputs.size) return { ok: false, message: "Ada bahan baku yang tidak dikenal." };

  const refId = `goreng-${Date.now().toString(36)}`;
  const base = { reason: "goreng", refType: "goreng", refId, date: startOf(date), note, createdBy: user.name };
  try {
    await prisma.$transaction(async (tx) => {
      for (const [materialId, q] of inputs) await moveMaterial(tx, { ...base, materialId, quantity: -q });
      for (const [materialId, q] of outs) await moveMaterial(tx, { ...base, materialId, quantity: q });
    });
  } catch (e) {
    // Raw material not in stock: buy it first (Kas) or correct the stock (Stock Opname).
    if (isStockShortage(e)) return { ok: false, message: e.message };
    throw e;
  }
  refresh();

  const used = materials.map((m) => `${formatQty(inputs.get(m.id)!)} ${m.unit} ${m.name}`).join(", ");
  const made = outputs.map((m) => `${formatQty(outs.get(m.id)!)} ${m.unit} ${m.name}`).join(", ");
  await logActivity("produksi", "catat goreng", `${used} → ${made} · tanggal ${date}`, refId, user);
  return { ok: true, message: `Tersimpan: ${used} → ${made}` };
}

export type FryingBatch = {
  refId: string;
  date: Date;
  note: string | null;
  createdBy: string | null;
  /** Hasil produksi rows (one per grade), positive quantities. */
  outputs: { materialId: string; quantity: number }[];
  /** Raw materials used, negative quantities. */
  inputs: { materialId: string; quantity: number }[];
};

/** Frying batches (newest first), each with all its grades and the raw materials used. */
export async function getFryingBatches(take = 15): Promise<FryingBatch[]> {
  await requirePermission("viewProduction");
  const recent = await prisma.materialMovement.findMany({
    where: { refType: "goreng", quantity: { gt: 0 } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: { refId: true },
    take: take * 4,
  });
  const refIds = [...new Set(recent.map((r) => r.refId).filter((r): r is string => Boolean(r)))].slice(0, take);
  if (refIds.length === 0) return [];
  const rows = await prisma.materialMovement.findMany({
    where: { refType: "goreng", refId: { in: refIds } },
    orderBy: { createdAt: "asc" },
  });
  return refIds.flatMap((refId) => {
    const mine = rows.filter((r) => r.refId === refId);
    const first = mine[0];
    if (!first) return [];
    return [
      {
        refId,
        date: first.date,
        note: first.note,
        createdBy: first.createdBy,
        outputs: mine.filter((r) => r.quantity > 0).map((r) => ({ materialId: r.materialId, quantity: r.quantity })),
        inputs: mine.filter((r) => r.quantity < 0).map((r) => ({ materialId: r.materialId, quantity: r.quantity })),
      },
    ];
  });
}

export async function deleteFryingBatch(refId: string): Promise<string | void> {
  await requireAdmin();
  const rows = await prisma.materialMovement.findMany({ where: { refType: "goreng", refId } });
  try {
    await prisma.$transaction((tx) => reverseMovements(tx, "goreng", refId));
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  refresh();
  const out = rows.filter((r) => r.quantity > 0);
  if (out.length)
    await logActivity(
      "produksi",
      "hapus goreng",
      `Batch ${toWibDate(out[0].date)}: hasil ${formatQty(out.reduce((t, r) => t + r.quantity, 0))} (stok dikembalikan)`,
      refId,
    );
}
