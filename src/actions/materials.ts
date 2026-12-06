"use server";

import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { MAX_QTY, formatQty, isMaterialKind, moveMaterial, parseQty, reverseMovements, roundQty } from "@/lib/materials";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { STAFF_BACKDATE_DAYS } from "@/lib/cash";

export type FormResult = { ok: boolean; message: string } | null;

const PURCHASED_KINDS = ["bahan_baku", "kemasan"];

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

  if (id) {
    await prisma.material.updateMany({ where: { id }, data: { name, kind, unit, minStock } });
  } else {
    const dup = await prisma.material.findFirst({ where: { kind, name: { equals: name, mode: "insensitive" } } });
    if (dup) return { ok: false, message: `"${name}" sudah ada.` };
    await prisma.material.create({ data: { name, kind, unit, minStock } });
  }
  refresh();
  await logActivity("stok", id ? "ubah bahan" : "tambah bahan", `${name} (${kind}, ${unit})`, id || null);
  return { ok: true, message: id ? `Tersimpan: ${name}` : `Ditambahkan: ${name} (${unit})` };
}

export async function setMaterialActive(id: string, isActive: boolean) {
  await requirePermission("manageMaterials");
  await prisma.material.updateMany({ where: { id }, data: { isActive } });
  refresh();
  await logActivity("stok", isActive ? "aktifkan bahan" : "nonaktifkan bahan", (await prisma.material.findUnique({ where: { id }, select: { name: true } }))?.name ?? id, id);
}

/**
 * Hand change from the stock page. mode: "masuk" adds, "pakai" takes out,
 * "opname" sets the stock to the counted amount (the difference is recorded).
 */
export async function adjustMaterial(id: string, formData: FormData) {
  const user = await requirePermission("editStock");
  const mode = String(formData.get("mode") ?? "");
  const qty = parseQty(formData.get("quantity"));
  if (!["masuk", "pakai", "opname"].includes(mode)) return;
  if (!Number.isFinite(qty) || qty < 0 || qty > MAX_QTY) return;
  if (mode !== "opname" && qty === 0) return;
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;

  const done = await prisma.$transaction(async (tx) => {
    const m = await tx.material.findUnique({ where: { id } });
    if (!m) return null;
    // Bahan baku / kemasan only come in through a purchase in Kas (price + vendor recorded).
    if (mode === "masuk" && PURCHASED_KINDS.includes(m.kind)) return null;
    const change = mode === "masuk" ? qty : mode === "pakai" ? -qty : roundQty(qty - m.stock);
    await moveMaterial(tx, {
      materialId: id,
      quantity: change,
      reason: mode,
      date: startOf(toWibDate(new Date())),
      note: mode === "opname" ? [`hitung fisik ${formatQty(qty)} ${m.unit}`, note].filter(Boolean).join(" · ") : note,
      createdBy: user.name,
    });
    return { m, change };
  });
  refresh();
  if (done)
    await logActivity(
      "stok",
      mode === "opname" ? "hitung fisik" : mode === "pakai" ? "stok keluar" : "stok masuk",
      `${done.m.name}: ${done.change > 0 ? "+" : ""}${formatQty(done.change)} ${done.m.unit} (jadi ${formatQty(done.m.stock + done.change)})${note ? ` · ${note}` : ""}`,
      id,
      user,
    );
}

/**
 * Frying batch: raw materials used (bahan baku, e.g. bawang merah + minyak) turn into
 * production output (bawang goreng curah). All rows share one refId so the batch can be
 * deleted as a whole.
 */
export async function recordFryingBatch(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("workProduction");
  const outputId = String(formData.get("outputId") ?? "");
  const outputQty = parseQty(formData.get("outputQty"));
  const date = String(formData.get("date") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  const inputIds = formData.getAll("inputId").map(String);
  const inputQtys = formData.getAll("inputQty").map((v) => parseQty(v));

  const today = toWibDate(new Date());
  if (!isDate(date) || date > today) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  if (user.role !== "admin" && date < addDays(today, -STAFF_BACKDATE_DAYS))
    return { ok: false, message: `Tanggal paling lama ${STAFF_BACKDATE_DAYS} hari yang lalu. Hubungi admin untuk yang lebih lama.` };

  const output = await prisma.material.findUnique({ where: { id: outputId } });
  if (output?.kind !== "hasil_produksi") return { ok: false, message: "Pilih hasil produksinya." };
  if (!Number.isFinite(outputQty) || outputQty <= 0 || outputQty > MAX_QTY) return { ok: false, message: "Isi berat hasil gorengnya." };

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
  await prisma.$transaction(async (tx) => {
    for (const [materialId, q] of inputs) await moveMaterial(tx, { ...base, materialId, quantity: -q });
    await moveMaterial(tx, { ...base, materialId: output.id, quantity: outputQty });
  });
  refresh();

  const used = materials.map((m) => `${formatQty(inputs.get(m.id)!)} ${m.unit} ${m.name}`).join(", ");
  await logActivity("produksi", "catat goreng", `${used} → ${formatQty(outputQty)} ${output.unit} ${output.name} · tanggal ${date}`, refId, user);
  return { ok: true, message: `Tersimpan: ${used} → ${formatQty(outputQty)} ${output.unit} ${output.name}` };
}

/** Frying batches (newest first) with their rows, for the production page. */
export async function getFryingBatches(take = 15) {
  await requirePermission("viewProduction");
  const outputs = await prisma.materialMovement.findMany({
    where: { refType: "goreng", quantity: { gt: 0 } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
  });
  const refIds = outputs.map((o) => o.refId!).filter(Boolean);
  const rows = refIds.length ? await prisma.materialMovement.findMany({ where: { refType: "goreng", refId: { in: refIds } } }) : [];
  return outputs.map((o) => ({ ...o, inputs: rows.filter((r) => r.refId === o.refId && r.quantity < 0) }));
}

export async function deleteFryingBatch(refId: string) {
  await requireAdmin();
  const rows = await prisma.materialMovement.findMany({ where: { refType: "goreng", refId } });
  await prisma.$transaction((tx) => reverseMovements(tx, "goreng", refId));
  refresh();
  const out = rows.find((r) => r.quantity > 0);
  if (out) await logActivity("produksi", "hapus goreng", `Batch ${toWibDate(out.date)}: hasil ${formatQty(out.quantity)} (stok dikembalikan)`, refId);
}
