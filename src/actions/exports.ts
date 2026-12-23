"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { formatIDR } from "@/lib/currency";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { nextDocNumber } from "@/lib/doc-number";
import { encryptField, isEncryptionReady } from "@/lib/field-crypto";
import { INCOTERMS, exportTotals, usd, type ExportItem } from "@/lib/export-docs";
import { EXPORT_KEYS } from "@/lib/export-settings";
import { updateMarketplaceOrderStatus } from "@/actions/marketplace";
import type { MarketplaceItem } from "@/actions/marketplace";
import { spreadDiscount } from "@/lib/voucher";
import { isPaket } from "@/lib/paket";

const MAX_LINES = 50;

type FormResult = { ok: boolean; message: string } | null;

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;
const num = (v: FormDataEntryValue | null | undefined, max = 1e9) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n <= max ? n : 0;
};
const cents = (v: FormDataEntryValue | null | undefined) => Math.round(num(v, 1e8) * 100);

function refresh() {
  revalidatePath("/admin/ekspor", "layout");
  revalidatePath("/admin/orders");
  revalidatePath("/admin/production");
}

export async function getExportDeals() {
  await requireAdmin();
  return prisma.exportDeal.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
}

/** By number (QE-…) or internal id. */
export async function getExportDeal(key: string) {
  await requireAdmin();
  const k = String(key).trim().slice(0, 64);
  return prisma.exportDeal.findFirst({ where: { OR: [{ number: k }, { id: k }] } });
}

/** Create or update a deal while it is still a quotation (draft / quoted). */
export async function saveExportDeal(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const buyerCompany = text(formData.get("buyerCompany"), 160);
  const buyerCountry = text(formData.get("buyerCountry"), 80);
  if (!buyerCompany || !buyerCountry) return { ok: false, message: "Isi nama perusahaan pembeli dan negaranya." };
  const incoterm = String(formData.get("incoterm") ?? "");
  if (!(INCOTERMS as readonly string[]).includes(incoterm)) return { ok: false, message: "Pilih Incoterm." };

  const ids = formData.getAll("productId").map(String).slice(0, MAX_LINES);
  const products = await prisma.product.findMany({ where: { id: { in: ids.filter(Boolean) } }, select: { id: true, nameEn: true, category: true } });
  // Paket satuan only go inside a box: never sold on their own, not even for export.
  if (products.some((p) => isPaket(p.category))) return { ok: false, message: "Paket satuan tidak dijual sendiri; pilih produk box / pouch-nya." };
  const field = (name: string) => formData.getAll(name);
  const items: ExportItem[] = [];
  for (let i = 0; i < ids.length; i++) {
    const p = products.find((x) => x.id === ids[i]);
    const quantity = Math.round(num(field("quantity")[i], 1_000_000));
    if (!p || quantity <= 0) continue;
    items.push({
      productId: p.id,
      description: text(field("description")[i], 200) ?? p.nameEn,
      hsCode: text(field("hsCode")[i], 20) ?? "",
      unit: text(field("unit")[i], 20) ?? "pcs",
      quantity,
      unitPriceCents: cents(field("unitPrice")[i]),
      cartons: Math.round(num(field("cartons")[i], 100_000)),
      netKg: Math.round(num(field("netKg")[i], 1_000_000) * 100) / 100,
      grossKg: Math.round(num(field("grossKg")[i], 1_000_000) * 100) / 100,
    });
  }
  if (items.length === 0) return { ok: false, message: "Isi minimal satu produk dengan jumlahnya." };
  const extra = { freightCents: cents(formData.get("freight")), insuranceCents: cents(formData.get("insurance")), discountCents: cents(formData.get("discount")) };
  const totals = exportTotals(items, extra);
  if (totals.subtotal + extra.freightCents + extra.insuranceCents > 2_000_000_000) return { ok: false, message: "Total terlalu besar." };
  if (extra.discountCents > totals.subtotal) return { ok: false, message: "Diskon lebih besar dari harga barang." };
  const valid = String(formData.get("validUntil") ?? "");
  const data = {
    buyerCompany,
    buyerCountry,
    buyerName: text(formData.get("buyerName"), 120),
    buyerEmail: text(formData.get("buyerEmail"), 160),
    buyerPhone: text(formData.get("buyerPhone"), 40),
    buyerAddress: text(formData.get("buyerAddress"), 500),
    incoterm,
    portOfLoading: text(formData.get("portOfLoading"), 120),
    destination: text(formData.get("destination"), 120),
    paymentTerms: text(formData.get("paymentTerms"), 500),
    leadTime: text(formData.get("leadTime"), 120),
    validUntil: startOf(isDate(valid) ? valid : addDays(toWibDate(new Date()), 30)),
    items,
    ...extra,
    totalCents: totals.total,
    notes: text(formData.get("notes"), 1000),
    inquiryId: text(formData.get("inquiryId"), 40),
  };

  if (id) {
    const d = await prisma.exportDeal.findUnique({ where: { id }, select: { status: true, number: true } });
    if (!d) return { ok: false, message: "Penawaran tidak ditemukan." };
    if (!["draft", "quoted"].includes(d.status)) return { ok: false, message: "Penawaran yang sudah jadi PI tidak bisa diubah." };
    await prisma.exportDeal.update({ where: { id }, data });
    refresh();
    await logActivity("pesanan", "ubah penawaran ekspor", `${d.number} · ${buyerCompany} · ${usd(totals.total)}`, id, user);
    redirect(`/admin/ekspor/${d.number}`);
  }
  const deal = await prisma.$transaction(async (tx) =>
    tx.exportDeal.create({
      data: {
        ...data,
        number: await nextDocNumber(tx, "QE", async (t, prefix) => (await t.exportDeal.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } })).map((x) => x.number)),
        createdBy: user.name,
      },
    }),
  );
  if (data.inquiryId) await prisma.inquiry.updateMany({ where: { id: data.inquiryId, status: "new" }, data: { status: "processing", handledBy: user.name } });
  refresh();
  await logActivity("pesanan", "buat penawaran ekspor", `${deal.number} · ${buyerCompany} (${buyerCountry}) · ${usd(totals.total)}`, deal.id, user);
  redirect(`/admin/ekspor/${deal.number}`);
}

/** The quotation was sent to the buyer. */
export async function markExportQuoted(id: string) {
  const user = await requireAdmin();
  const d = await prisma.exportDeal.findUnique({ where: { id }, select: { number: true, status: true } });
  if (!d || d.status !== "draft") return;
  await prisma.exportDeal.update({ where: { id }, data: { status: "quoted" } });
  refresh();
  await logActivity("pesanan", "penawaran ekspor terkirim", d.number, id, user);
}

/**
 * Buyer accepts: issue the proforma invoice (PI-…) and an internal Reseller order in IDR at the
 * given rate, so the DP rule (before Diproses), stock, cash and receivables work as for resellers.
 */
export async function issueProforma(id: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const rate = num(formData.get("rate"), 1_000_000);
  if (rate < 1000) return { ok: false, message: "Isi kurs USD → IDR hari ini (mis. 16000)." };
  const d = await prisma.exportDeal.findUnique({ where: { id } });
  if (!d || !["draft", "quoted"].includes(d.status)) return { ok: false, message: "Penawaran ini sudah jadi PI atau dibatalkan." };
  const items = d.items as ExportItem[];
  const toIdr = (c: number) => Math.round((c / 100) * rate);
  const listed: MarketplaceItem[] = items.map((i) => ({ productId: i.productId, name: i.description, quantity: i.quantity, price: toIdr(i.unitPriceCents) }));
  const listedGoods = listed.reduce((t, i) => t + i.price * i.quantity, 0);
  // The discount is spread over the item prices (as for quotations), so sales and margins show what
  // the buyer pays for the goods; freight and insurance stay on top in the total. The total is built
  // from these rupiah amounts, so items + extras add up to it exactly.
  const discount = Math.min(toIdr(d.discountCents), listedGoods);
  const orderItems = spreadDiscount(listed, discount);
  const goods = orderItems.reduce((t, i) => t + i.price * i.quantity, 0);
  const total = goods + toIdr(d.freightCents) + toIdr(d.insuranceCents);
  if (total > 2_000_000_000) return { ok: false, message: "Total dalam Rupiah terlalu besar." };

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.exportDeal.updateMany({ where: { id, status: { in: ["draft", "quoted"] } }, data: { status: "accepted" } });
    if (!claimed.count) return null;
    const piNumber = await nextDocNumber(tx, "PI", async (t, prefix) =>
      (await t.exportDeal.findMany({ where: { piNumber: { startsWith: prefix } }, select: { piNumber: true } })).map((x) => x.piNumber),
    );
    const order = await tx.marketplaceOrder.create({
      data: {
        channel: "reseller",
        externalId: piNumber,
        paymentMethod: "transfer",
        customerName: `${d.buyerCompany} (${d.buyerCountry})`,
        customerPhone: d.buyerPhone,
        address: [d.buyerAddress, d.buyerCountry].filter(Boolean).join(", "),
        items: orderItems,
        total,
        notes: [
          `Ekspor ${d.number} / ${piNumber}`,
          `${usd(d.totalCents)} × kurs ${rate.toLocaleString("id-ID")}`,
          `${d.incoterm}${d.portOfLoading ? ` ${d.portOfLoading}` : ""}`,
          total !== goods ? `freight / asuransi ${formatIDR(total - goods)}` : "",
          discount ? `diskon ${formatIDR(discount)}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        status: "baru",
      },
    });
    await tx.exportDeal.update({ where: { id }, data: { piNumber, piDate: startOf(toWibDate(new Date())), usdRate: rate, orderId: order.id } });
    return { piNumber, order };
  });
  if (!result) return { ok: false, message: "Penawaran ini sudah jadi PI." };
  refresh();
  await logActivity("pesanan", "terbit proforma invoice", `${d.number} → ${result.piNumber} · ${d.buyerCompany} · ${usd(d.totalCents)} (${formatIDR(total)})`, id, user);
  return { ok: true, message: `${result.piNumber} terbit. Pesanan internal ${formatIDR(total)} dibuat: catat DP-nya di Pesanan → Reseller.` };
}

/**
 * Shipment: issue the commercial invoice (CI-…) and packing list. The internal order moves to
 * Dikirim, which needs it Lunas or tempo allowed (the Reseller rule), else nothing changes.
 */
export async function issueCommercial(id: string, _prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const d = await prisma.exportDeal.findUnique({ where: { id } });
  if (!d || d.status !== "accepted" || !d.orderId) return { ok: false, message: "Terbitkan Proforma Invoice dulu." };
  const etd = String(formData.get("etd") ?? "");
  const refused = await updateMarketplaceOrderStatus(d.orderId, "dikirim");
  if (refused) return { ok: false, message: refused };
  const ciNumber = await prisma.$transaction(async (tx) => {
    // Claimed first: a double click must not issue two commercial invoices.
    const claimed = await tx.exportDeal.updateMany({ where: { id, status: "accepted" }, data: { status: "shipped" } });
    if (!claimed.count) return null;
    const ci = await nextDocNumber(tx, "CI", async (t, prefix) =>
      (await t.exportDeal.findMany({ where: { ciNumber: { startsWith: prefix } }, select: { ciNumber: true } })).map((x) => x.ciNumber),
    );
    await tx.exportDeal.update({
      where: { id },
      data: {
        ciNumber: ci,
        ciDate: startOf(toWibDate(new Date())),
        vessel: text(formData.get("vessel"), 120),
        containerNo: text(formData.get("containerNo"), 120),
        etd: isDate(etd) ? startOf(etd) : null,
      },
    });
    return ci;
  });
  if (!ciNumber) return { ok: false, message: "Commercial Invoice sudah terbit." };
  refresh();
  await logActivity("pesanan", "terbit commercial invoice", `${d.number} → ${ciNumber} · ${d.buyerCompany}`, id, user);
  return { ok: true, message: `${ciNumber} dan Packing List terbit. Pesanan internal ditandai Dikirim.` };
}

/** Cancel before the PI, or after it once the internal order is cancelled (Batal). */
export async function cancelExportDeal(id: string): Promise<string | void> {
  const user = await requireAdmin();
  const d = await prisma.exportDeal.findUnique({ where: { id } });
  if (!d || d.status === "cancelled") return;
  if (d.status === "shipped") return "Sudah dikirim (CI terbit): tidak bisa dibatalkan.";
  if (d.status === "accepted" && d.orderId) {
    const order = await prisma.marketplaceOrder.findUnique({ where: { id: d.orderId }, select: { status: true } });
    if (order && order.status !== "batal") return "Batalkan dulu pesanan internalnya (Pesanan → Reseller → status Batal), baru penawaran ini.";
  }
  await prisma.exportDeal.update({ where: { id }, data: { status: "cancelled" } });
  refresh();
  await logActivity("pesanan", "batal penawaran ekspor", d.number, id, user);
}

/** Exporter data on the documents (admin). */
export async function saveExportSettings(_prev: FormResult, formData: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const ops = [];
  for (const [field, key] of Object.entries(EXPORT_KEYS)) {
    let value = String(formData.get(field) ?? "").trim().slice(0, 300);
    if (field === "bankAccount") {
      value = value.replace(/[^\dA-Za-z-]/g, "");
      if (value && !isEncryptionReady()) return { ok: false, message: "Kunci enkripsi belum diatur di server, jadi no. rekening belum bisa disimpan." };
      value = encryptField(value) ?? "";
    }
    if (field === "swift") value = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11);
    ops.push(value ? prisma.siteSettings.upsert({ where: { key }, update: { value }, create: { key, value } }) : prisma.siteSettings.deleteMany({ where: { key } }));
  }
  await prisma.$transaction(ops);
  revalidatePath("/admin/settings");
  revalidatePath("/admin/ekspor", "layout");
  await logActivity("sistem", "ubah data ekspor", "rekening USD, SWIFT, NIB, Incoterm, pelabuhan, syarat bayar", null, user);
  return { ok: true, message: "Data ekspor tersimpan." };
}
