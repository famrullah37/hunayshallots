"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { nextDocNumber } from "@/lib/doc-number";
import { requirePermission } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { roleLabel } from "@/lib/roles";
import { PAKET_CATEGORY } from "@/lib/paket";
import { openWorkFor } from "@/lib/open-work";

export type FormResult = { ok: boolean; message: string } | null;

function refresh() {
  revalidatePath("/admin/stock/permintaan");
  revalidatePath("/admin/production");
  revalidatePath("/admin");
}


/** Open requests (oldest first) and the last 40 handled ones, with the PO number when there is one. */
export async function getStockRequests() {
  await requirePermission("viewStockRequests");
  const [open, done] = await Promise.all([
    prisma.stockRequest.findMany({ where: { status: "diajukan" }, orderBy: { createdAt: "asc" } }),
    prisma.stockRequest.findMany({ where: { status: { not: "diajukan" } }, orderBy: { createdAt: "desc" }, take: 40 }),
  ]);
  const pos = await prisma.productionOrder.findMany({
    where: { id: { in: done.map((r) => r.poId).filter((x): x is string => Boolean(x)) } },
    select: { id: true, number: true, status: true },
  });
  const poOf = new Map(pos.map((p) => [p.id, p]));
  return [...open, ...done].map((r) => ({ ...r, po: r.poId ? (poOf.get(r.poId) ?? null) : null }));
}

export async function getOpenStockRequestCount() {
  await requirePermission("viewStockRequests");
  return prisma.stockRequest.count({ where: { status: "diajukan" } });
}

/** Anyone on the team asks for stock of a packed product. */
export async function createStockRequest(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("requestStock");
  const productId = String(formData.get("productId") ?? "");
  const quantity = Math.round(Number(formData.get("quantity")));
  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  const product = await prisma.product.findFirst({
    // Trading goods are bought, paket satuan only go inside a box: neither is requested here.
    where: { id: productId, NOT: { category: { in: ["dagangan", PAKET_CATEGORY] } } },
    select: { id: true, nameId: true },
  });
  if (!product) return { ok: false, message: "Pilih produknya (barang dagangan dibeli, bukan diproduksi)." };
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100_000) return { ok: false, message: "Isi jumlah pcs yang dibutuhkan." };
  // Something is already being made or asked for: say so before a second request for the same need.
  const open = await openWorkFor(product.id);
  if (open && formData.get("dup") !== "1")
    return {
      ok: false,
      message: `Sudah ada untuk ${product.nameId}: ${open}. Kalau memang perlu tambahan, centang "Tetap ajukan" lalu kirim lagi.`,
    };
  const r = await prisma.$transaction(async (tx) =>
    tx.stockRequest.create({
    data: {
      number: await nextDocNumber(tx, "PS", async (t, prefix) =>
        (await t.stockRequest.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } })).map((x) => x.number),
      ),
      productId: product.id,
      productName: product.nameId,
      quantity,
      note,
      requestedBy: user.name,
      requestedById: user.id,
      requestedRole: roleLabel(user.role),
    },
    }),
  );
  refresh();
  await logActivity("produksi", "minta stok", `${r.number}: ${quantity} pcs ${product.nameId}${note ? ` · ${note}` : ""}`, r.id, user);
  return { ok: true, message: `${r.number} terkirim ke Produksi: ${quantity} pcs ${product.nameId}.` };
}

/** The requester (or admin) withdraws a request that is not handled yet. */
export async function cancelStockRequest(id: string): Promise<string | void> {
  const user = await requirePermission("viewStockRequests");
  const r = await prisma.stockRequest.findUnique({ where: { id } });
  if (!r) return;
  if (user.role !== "admin" && r.requestedById !== user.id) return "Hanya yang meminta atau admin yang bisa membatalkan.";
  const { count } = await prisma.stockRequest.updateMany({ where: { id, status: "diajukan" }, data: { status: "dibatalkan", decidedBy: user.name, decidedAt: new Date() } });
  if (!count) return "Permintaan ini sudah diproses Produksi.";
  refresh();
  await logActivity("produksi", "batal minta stok", `${r.number}: ${r.quantity} pcs ${r.productName}`, id, user);
}

/** Production (or admin) declines, with a reason the requester sees. (Accepting = making a PO from it.) */
export async function declineStockRequest(id: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requirePermission("handleStockRequests");
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (!reason) return { ok: false, message: "Tulis alasannya, mis. stok gudang masih cukup." };
  const r = await prisma.stockRequest.findUnique({ where: { id } });
  if (!r) return { ok: false, message: "Permintaan tidak ditemukan." };
  const { count } = await prisma.stockRequest.updateMany({
    where: { id, status: "diajukan" },
    data: { status: "ditolak", decidedBy: user.name, decidedAt: new Date(), decisionNote: reason },
  });
  if (!count) return { ok: false, message: "Permintaan ini sudah diproses." };
  refresh();
  await logActivity("produksi", "tolak minta stok", `${r.number} dari ${r.requestedBy ?? "-"}: ${reason}`, id, user);
  return { ok: true, message: `${r.number} ditolak.` };
}
