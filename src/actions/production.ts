"use server";

import { StockShortage, isStockShortage, takeBackProductStock } from "@/lib/stock";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/actions/auth";
import { MAX_QTY, formatQty, moveMaterial, parseQty, reverseMovements, smallUnit } from "@/lib/materials";
import { isDate, startOf, toWibDate } from "@/lib/period";
import type { FormResult } from "@/actions/materials";
import { isPaket, packable } from "@/lib/paket";
import { openWorkFor } from "@/lib/open-work";

/**
 * What a new PO of `pcs` pieces lacks, after the stock already promised to open POs
 * (baru / dikerjakan: their materials only come out of stock when they are done).
 */
async function shortages(productId: string, pcs: number) {
  const [recipe, openPos] = await Promise.all([
    prisma.productMaterial.findMany({ where: { productId } }),
    prisma.productionOrder.findMany({ where: { status: { in: ["baru", "dikerjakan"] } }, select: { productId: true, quantity: true } }),
  ]);
  if (recipe.length === 0) return componentShortages(productId, pcs, openPos);
  const [materials, openRecipes] = await Promise.all([
    prisma.material.findMany({ where: { id: { in: recipe.map((r) => r.materialId) } } }),
    prisma.productMaterial.findMany({
      where: { productId: { in: openPos.map((p) => p.productId) }, materialId: { in: recipe.map((r) => r.materialId) } },
    }),
  ]);
  const reserved = new Map<string, number>();
  for (const po of openPos)
    for (const r of openRecipes.filter((x) => x.productId === po.productId))
      reserved.set(r.materialId, (reserved.get(r.materialId) ?? 0) + r.quantity * po.quantity);
  const short = recipe.flatMap((r) => {
    const m = materials.find((x) => x.id === r.materialId);
    if (!m) return [];
    const available = m.stock - (reserved.get(m.id) ?? 0);
    const need = r.quantity * pcs;
    return need > available + 1e-9 ? [`${m.name} kurang ${formatQty(need - Math.max(available, 0))} ${m.unit}`] : [];
  });
  return [...short, ...(await componentShortages(productId, pcs, openPos))];
}

/** Paket satuan a new PO of `pcs` pieces lacks, after the packs promised to open POs. */
async function componentShortages(productId: string, pcs: number, openPos: { productId: string; quantity: number }[]) {
  const parts = await prisma.productComponent.findMany({ where: { productId } });
  if (parts.length === 0) return [];
  const [packs, openParts] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: parts.map((c) => c.componentId) } }, select: { id: true, nameId: true, stock: true } }),
    prisma.productComponent.findMany({
      where: { productId: { in: openPos.map((p) => p.productId) }, componentId: { in: parts.map((c) => c.componentId) } },
    }),
  ]);
  const reserved = new Map<string, number>();
  for (const po of openPos)
    for (const c of openParts.filter((x) => x.productId === po.productId))
      reserved.set(c.componentId, (reserved.get(c.componentId) ?? 0) + c.quantity * po.quantity);
  return parts.flatMap((c) => {
    const p = packs.find((x) => x.id === c.componentId);
    if (!p) return [];
    const available = p.stock - (reserved.get(p.id) ?? 0);
    const need = c.quantity * pcs;
    return need > available ? [`${p.nameId} kurang ${need - Math.max(available, 0)} pcs`] : [];
  });
}

function refresh() {
  revalidatePath("/admin/production");
  revalidatePath("/admin/stock");
  revalidatePath("/admin");
}

export async function getProductionOrders() {
  await requirePermission("viewProduction");
  // Open orders first (oldest due first), then the latest 50 closed ones.
  const [open, closed] = await Promise.all([
    prisma.productionOrder.findMany({
      where: { status: { in: ["baru", "dikerjakan"] } },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    }),
    prisma.productionOrder.findMany({
      where: { status: { in: ["selesai", "batal"] } },
      orderBy: { updatedAt: "desc" },
      take: 50,
    }),
  ]);
  return { open, closed };
}

/** productId → [{ materialId, quantity per piece }] */
export async function getRecipes() {
  await requirePermission("viewProduction");
  const rows = await prisma.productMaterial.findMany();
  const map = new Map<string, { materialId: string; quantity: number }[]>();
  for (const r of rows) map.set(r.productId, [...(map.get(r.productId) ?? []), { materialId: r.materialId, quantity: r.quantity }]);
  return map;
}

/** productId → [{ componentId, quantity per piece }]: the paket satuan in each recipe. */
export async function getComponents() {
  await requirePermission("viewProduction");
  const rows = await prisma.productComponent.findMany();
  const map = new Map<string, { componentId: string; quantity: number }[]>();
  for (const r of rows) map.set(r.productId, [...(map.get(r.productId) ?? []), { componentId: r.componentId, quantity: r.quantity }]);
  return map;
}

/** Replace a product's packing recipe with the rows in the form (empty quantity = remove). */
export async function saveRecipe(productId: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  await requirePermission("manageMaterials");
  const ids = formData.getAll("materialId").map(String);
  const qtys = formData.getAll("quantity").map((v) => (String(v).trim() ? parseQty(v) : 0));
  const rows = new Map<string, number>();
  for (let i = 0; i < ids.length; i++) {
    if (!ids[i] || !qtys[i]) continue;
    if (!Number.isFinite(qtys[i]) || qtys[i] < 0 || qtys[i] > 10_000_000) return { ok: false, message: "Ada jumlah yang tidak valid." };
    rows.set(ids[i], qtys[i]);
  }
  const mats = await prisma.material.findMany({
    where: { id: { in: [...rows.keys()] } },
    select: { id: true, unit: true, kind: true, name: true, usedInPacking: true },
  });
  if (mats.length !== rows.size) return { ok: false, message: "Ada bahan yang tidak dikenal." };
  // Raw materials are used up at Catat Goreng; a recipe holds production output, packaging and
  // the bumbu marked as used while packing.
  const raw = mats.filter((m) => !packable(m));
  if (raw.length) {
    return { ok: false, message: `${raw.map((m) => m.name).join(", ")} adalah bahan baku (sudah dipotong saat Catat Goreng), tidak bisa masuk resep kemas.` };
  }

  // Paket satuan used by this product (whole pieces), e.g. 1 pack of each flavour in a box.
  const partIds = formData.getAll("componentId").map(String);
  const partQtys = formData.getAll("componentQty").map((v) => (String(v).trim() ? Number(v) : 0));
  const parts = new Map<string, number>();
  for (let i = 0; i < partIds.length; i++) {
    if (!partIds[i] || !partQtys[i]) continue;
    if (!Number.isInteger(partQtys[i]) || partQtys[i] < 0 || partQtys[i] > 10_000) return { ok: false, message: "Jumlah paket satuan harus bilangan bulat." };
    parts.set(partIds[i], partQtys[i]);
  }
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { nameId: true, category: true } });
  if (!product) return { ok: false, message: "Produk tidak ditemukan." };
  if (parts.size) {
    if (isPaket(product.category)) return { ok: false, message: "Paket satuan tidak bisa berisi paket satuan lain." };
    if (parts.has(productId)) return { ok: false, message: "Produk tidak bisa memakai dirinya sendiri." };
    const packs = await prisma.product.findMany({ where: { id: { in: [...parts.keys()] } }, select: { category: true } });
    if (packs.length !== parts.size || packs.some((p) => !isPaket(p.category))) return { ok: false, message: "Ada paket satuan yang tidak dikenal." };
  }
  // Typed in the smallest unit (gr / ml): store per piece in the stock unit (kg / liter).
  for (const m of mats) rows.set(m.id, rows.get(m.id)! / smallUnit(m.unit).factor);

  await prisma.$transaction([
    prisma.productMaterial.deleteMany({ where: { productId } }),
    prisma.productMaterial.createMany({
      data: [...rows].map(([materialId, quantity]) => ({ productId, materialId, quantity })),
    }),
    prisma.productComponent.deleteMany({ where: { productId } }),
    prisma.productComponent.createMany({
      data: [...parts].map(([componentId, quantity]) => ({ productId, componentId, quantity })),
    }),
  ]);
  refresh();
  const count = rows.size + parts.size;
  await logActivity(
    "produksi",
    "ubah resep",
    `${product.nameId}: ${rows.size} bahan${parts.size ? ` + ${parts.size} paket satuan` : ""} per pcs`,
    productId,
  );
  return { ok: true, message: count ? `Tersimpan (${count} isi per pcs).` : "Resep dikosongkan." };
}

/** PO-yymmdd-NN, numbered per day. */
async function nextNumber() {
  const today = toWibDate(new Date());
  const prefix = `PO-${today.slice(2).replaceAll("-", "")}-`;
  const count = await prisma.productionOrder.count({ where: { number: { startsWith: prefix } } });
  return `${prefix}${String(count + 1).padStart(2, "0")}`;
}

export async function createProductionOrder(_prev: FormResult, formData: FormData): Promise<FormResult> {
  // A PO answering a stock request may be made by production too; other POs only by the admin.
  const user = await requirePermission(formData.get("requestId") ? "handleStockRequests" : "createProductionOrder");
  const productId = String(formData.get("productId") ?? "");
  const quantity = Math.round(Number(formData.get("quantity")));
  const due = String(formData.get("dueDate") ?? "");
  let note = String(formData.get("note") ?? "").trim().slice(0, 500) || null;
  // Made from a team member's stock request: their name goes on the PO and in the log.
  const requestId = String(formData.get("requestId") ?? "") || null;
  const request = requestId ? await prisma.stockRequest.findUnique({ where: { id: requestId } }) : null;
  if (requestId && (!request || request.status !== "diajukan")) return { ok: false, message: "Permintaan stok ini sudah diproses." };
  // A PO answering a request is for the requested product only (production may not make other POs).
  if (request && request.productId !== productId) return { ok: false, message: "Produk PO harus sama dengan produk yang diminta." };
  const requestText = request ? `permintaan ${request.number} dari ${request.requestedBy ?? "-"}` : "";
  if (request) note = [`Dari ${requestText}`, request.note, note].filter(Boolean).join(" · ").slice(0, 500);
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, nameId: true } });
  if (!product) return { ok: false, message: "Pilih produknya." };
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) return { ok: false, message: "Isi jumlah pcs yang harus dikemas." };
  if (due && !isDate(due)) return { ok: false, message: "Tanggal target tidak valid." };
  // A PO (or a waiting request) for this product already exists: warn before a second one. A PO
  // made from a request is that request's answer, so only other open work counts there.
  const open = await openWorkFor(productId, { exceptRequestId: request?.id });
  if (open && formData.get("dup") !== "1")
    return {
      ok: false,
      message: `Sudah ada untuk ${product.nameId}: ${open}. Kalau memang perlu tambahan, centang "Tetap buat PO" lalu kirim lagi.`,
    };
  // Not enough curah / kemasan: hold the PO unless the admin ticked "tetap kirim".
  const short = await shortages(productId, quantity);
  if (short.length > 0 && formData.get("force") !== "1")
    return { ok: false, message: `Stok tidak cukup: ${short.join(", ")}. Kurangi jumlahnya, atau centang "Tetap kirim" kalau produksi akan goreng dulu.` };

  // Two admins creating at the same moment could get the same number: retry once.
  for (let attempt = 0; ; attempt++) {
    try {
      const po = await prisma.$transaction(async (tx) => {
        const po = await tx.productionOrder.create({
          data: {
            number: await nextNumber(),
            productId,
            productName: product.nameId,
            quantity,
            dueDate: due ? startOf(due) : null,
            note,
            createdBy: user.name,
          },
        });
        if (request) {
          const { count } = await tx.stockRequest.updateMany({
            where: { id: request.id, status: "diajukan" },
            data: { status: "jadi_po", poId: po.id, decidedBy: user.name, decidedAt: new Date() },
          });
          if (!count) throw new Error("Permintaan stok ini sudah diproses.");
        }
        return po;
      });
      if (request) revalidatePath("/admin/stock/permintaan");
      refresh();
      await logActivity(
        "produksi",
        "buat PO",
        `${po.number}: ${quantity} pcs ${product.nameId}${requestText ? ` · ${requestText}` : ""}${short.length ? ` (tetap kirim, ${short.join(", ")})` : ""}`,
        po.id,
        user,
      );
      return {
        ok: true,
        message: `${po.number} dibuat: kemas ${quantity} pcs ${product.nameId}.${short.length ? ` Perhatian: ${short.join(", ")}.` : ""}`,
      };
    } catch (err) {
      if (err instanceof Error && err.message === "Permintaan stok ini sudah diproses.") return { ok: false, message: err.message };
      if (attempt >= 2 || (err as { code?: string }).code !== "P2002") throw err;
    }
  }
}

export async function startProductionOrder(id: string) {
  await requirePermission("workProduction");
  const { count } = await prisma.productionOrder.updateMany({ where: { id, status: "baru" }, data: { status: "dikerjakan" } });
  refresh();
  if (count) {
    const po = await prisma.productionOrder.findUnique({ where: { id }, select: { number: true, quantity: true, productName: true } });
    await logActivity("produksi", "mulai PO", po ? `${po.number}: ${po.quantity} pcs ${po.productName}` : id, id);
  }
}

/**
 * Packing done: product stock up by the pieces actually packed, and the recipe's
 * materials (curah, pouch, stiker, ...) taken out of stock. Refused when a material is not
 * in stock (it never goes below zero).
 */
export async function completeProductionOrder(id: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("workProduction");
  const produced = Math.round(Number(formData.get("producedQty")));
  const doneNote = String(formData.get("doneNote") ?? "").trim().slice(0, 300) || null;
  if (!Number.isFinite(produced) || produced <= 0 || produced > 1_000_000) return { ok: false, message: "Isi jumlah pcs yang jadi." };

  let result;
  try {
  result = await prisma.$transaction(async (tx) => {
    const po = await tx.productionOrder.findUnique({ where: { id } });
    if (!po || !["baru", "dikerjakan"].includes(po.status)) return null;
    const recipe = await tx.productMaterial.findMany({ where: { productId: po.productId } });
    const parts = await tx.productComponent.findMany({ where: { productId: po.productId } });
    // Without a recipe nothing would be taken from stock: goods would appear from nothing.
    // Fried onion products must also use a bawang goreng curah (hasil produksi), or paket
    // satuan that hold it.
    if (recipe.length === 0 && parts.length === 0)
      throw new StockShortage(`Resep kemas ${po.productName} belum diisi (Produksi → Resep), jadi curah dan kemasan tidak bisa dikurangi.`);
    const product = await tx.product.findUnique({ where: { id: po.productId }, select: { category: true, flavored: true } });
    // A flavoured product must take its bumbu, or the bumbu stock would never go down.
    if (product?.flavored) {
      const bumbu = await tx.material.count({ where: { id: { in: recipe.map((r) => r.materialId) }, kind: "bahan_baku", usedInPacking: true } });
      if (!bumbu)
        throw new StockShortage(
          `${po.productName} ditandai produk berasa, tetapi resepnya belum berisi bumbu. Isi bumbunya di Produksi → Resep (bahan baku bertanda Dipakai saat kemas).`,
        );
    }
    if (product && ["bawang-merah", "bawang-putih", "paket"].includes(product.category) && parts.length === 0) {
      const fried = await tx.material.count({ where: { id: { in: recipe.map((r) => r.materialId) }, kind: "hasil_produksi" } });
      if (!fried)
        throw new StockShortage(`Resep ${po.productName} belum memuat bawang goreng curah (hasil produksi). Lengkapi di Produksi → Resep.`);
    }
    const date = startOf(toWibDate(new Date()));
    for (const r of recipe) {
      const used = r.quantity * produced;
      if (used > MAX_QTY) continue;
      await moveMaterial(tx, {
        materialId: r.materialId,
        quantity: -used,
        reason: "kemas",
        refType: "po",
        refId: po.id,
        date,
        note: `${po.number} · ${produced} pcs ${po.productName}`,
        createdBy: user.name,
      });
    }
    // Paket satuan go into the box: their stock comes down, and the PO keeps what it took.
    for (const c of parts) {
      const used = c.quantity * produced;
      const { count } = await tx.product.updateMany({ where: { id: c.componentId, stock: { gte: used } }, data: { stock: { decrement: used } } });
      if (!count) {
        const pack = await tx.product.findUnique({ where: { id: c.componentId }, select: { nameId: true, stock: true } });
        throw new StockShortage(
          `Paket satuan ${pack?.nameId ?? "?"} kurang: perlu ${used} pcs, stok ${Math.max(pack?.stock ?? 0, 0)} pcs. Selesaikan PO paketnya dulu, atau kurangi jumlah jadi.`,
        );
      }
      await tx.productionOrderComponent.create({ data: { poId: po.id, productId: c.componentId, quantity: used } });
    }
    await tx.product.updateMany({ where: { id: po.productId }, data: { stock: { increment: produced } } });
    await tx.productionOrder.update({
      where: { id },
      data: { status: "selesai", producedQty: produced, doneNote, doneBy: user.name, doneAt: new Date() },
    });
    return { po, recipe: recipe.length + parts.length };
  });
  } catch (e) {
    // Curah / kemasan not in stock: the PO cannot be finished yet.
    if (isStockShortage(e))
      return { ok: false, message: e.message.startsWith("Stok ") ? `${e.message} Goreng / beli dulu, atau kurangi jumlah jadi.` : e.message };
    throw e;
  }
  if (!result) return { ok: false, message: "PO ini sudah selesai atau dibatalkan." };
  refresh();
  await logActivity(
    "produksi",
    "selesai PO",
    `${result.po.number}: jadi ${produced} dari ${result.po.quantity} pcs ${result.po.productName}${doneNote ? ` · ${doneNote}` : ""}`,
    id,
    user,
  );
  return {
    ok: true,
    message: `${result.po.number} selesai: stok ${result.po.productName} +${formatQty(produced)} pcs${
      result.recipe ? ", bahan & kemasan dikurangi" : " (resep belum diisi, bahan & kemasan tidak dikurangi)"
    }.`,
  };
}

/** Cancel an open PO, or undo a finished one (product stock and materials go back). */
export async function cancelProductionOrder(id: string): Promise<string | void> {
  await requirePermission("createProductionOrder");
  let cancelled;
  try {
    cancelled = await prisma.$transaction(async (tx) => {
      const po = await tx.productionOrder.findUnique({ where: { id } });
      if (!po || po.status === "batal") return null;
      if (po.status === "selesai") {
        // Only while the goods are still in stock: once sold, undoing would make the stock negative.
        if (po.producedQty) await takeBackProductStock(tx, po.productId, po.producedQty);
        await reverseMovements(tx, "po", po.id);
        // Paket satuan the box used go back into stock.
        const used = await tx.productionOrderComponent.findMany({ where: { poId: po.id } });
        for (const u of used) await tx.product.updateMany({ where: { id: u.productId }, data: { stock: { increment: u.quantity } } });
        await tx.productionOrderComponent.deleteMany({ where: { poId: po.id } });
      }
      await tx.productionOrder.update({ where: { id }, data: { status: "batal" } });
      return po;
    });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  refresh();
  if (cancelled)
    await logActivity(
      "produksi",
      "batal PO",
      `${cancelled.number}: ${cancelled.quantity} pcs ${cancelled.productName}${cancelled.status === "selesai" ? " (sudah selesai, stok dikembalikan)" : ""}`,
      id,
    );
}

/** POs the production team has not started yet: the badge / notification on the menu. */
export async function getNewPoCount(): Promise<number> {
  await requirePermission("viewProduction");
  return prisma.productionOrder.count({ where: { status: "baru" } });
}
