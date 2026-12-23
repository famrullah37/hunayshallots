"use server";

import { vendorKey } from "@/lib/vendor";
import { isStockShortage, takeBackProductStock } from "@/lib/stock";
import { clampStart, reportStart } from "@/lib/golive";
import { logActivity } from "@/lib/activity";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requirePermission } from "@/actions/auth";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { SALES_CATEGORY, STAFF_BACKDATE_DAYS, STOCK_KIND, TRADE_CATEGORY, VENDOR_PAYMENT_CATEGORY, categoriesFor, entryText, flowGroup, isCashType, looksLikeRequestNote, requestNumberOf } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import { addDays, isDate, startOf, toWibDate } from "@/lib/period";
import { paymentKey, toSales } from "@/lib/sales";
import { PAYMENT_METHODS } from "@/lib/status";
import { routeFor } from "@/lib/accounts";
import { getAccountDefaults } from "@/lib/accounts-server";
import { MAX_QTY, moveMaterial, parseQty, reverseMovements } from "@/lib/materials";
import { decryptField } from "@/lib/field-crypto";
import { debtKey } from "@/lib/payables-server";
import { createPaymentRequest } from "@/actions/payment-requests";
import { installmentTotals } from "@/lib/deposit-server";

export type CashRow = {
  key: string;
  date: Date;
  type: "in" | "out";
  category: string;
  description: string;
  amount: number;
  /** Hand-entered rows can be deleted; order rows follow the Lunas mark. */
  entryId?: string;
  /** Account the money is in; null = no account set for it yet. */
  accountId: string | null;
  /** Rows from a transfer between accounts (only in a per-account view). */
  transferId?: string;
  /** Payment request (PJ-…) the director paid this with: already in the books, never record it again. */
  requestNumber?: string;
};

const CHANNEL_SHORT: Record<string, string> = {
  hunayshallots: "hunayshallots.com",
  bawanghunay: "bawanghunay.com",
  tiktok: "TikTok Shop",
  shopee: "Shopee",
  instagram: "Instagram",
  reseller: "Reseller",
  pos: "Penjualan langsung",
};
const methodLabel = (m?: string | null) => PAYMENT_METHODS.find((p) => p.value === m)?.label ?? m ?? "";

/**
 * Every cash movement before `end`: hand-entered entries plus one "in" row per order
 * marked Lunas, dated when it was marked. Cancelled orders are left out (refunded).
 * localOk = false when bawanghunay.com could not be reached, so its paid orders are missing.
 */
export async function getCashRows(end: Date): Promise<{ rows: CashRow[]; localOk: boolean }> {
  await requirePermission("viewFinance");
  // After go-live only real transactions count (trial data before that day is left out).
  const from = await reportStart();
  const [entries, payments, defaults, vendorPayments, installments] = await Promise.all([
    // Tempo purchases moved no money: they are in Hutang until paid (VendorPayment below).
    prisma.cashEntry.findMany({ where: { date: { lt: end, ...(from ? { gte: from } : {}) }, dueDate: null } }),
    prisma.orderPayment.findMany({ where: { paidAt: { lt: end, ...(from ? { gte: from } : {}) } } }),
    getAccountDefaults(),
    prisma.vendorPayment.findMany({ where: { date: { lt: end, ...(from ? { gte: from } : {}) } } }),
    // Reseller DP / part payments: cash in on their own dates.
    prisma.orderInstallment.findMany({ where: { paidAt: { lt: end, ...(from ? { gte: from } : {}) } } }),
  ]);
  const paymentAccount = new Map(payments.map((p) => [paymentKey(p.channel, p.orderRef), p.accountId]));

  const refs = (channels: string[]) => payments.filter((p) => channels.includes(p.channel)).map((p) => p.orderRef);
  const localRefs = refs(["bawanghunay"]);
  const [exportOrders, manualOrders, products, localOrders] = await Promise.all([
    prisma.order.findMany({ where: { id: { in: refs(["hunayshallots"]) } } }),
    prisma.marketplaceOrder.findMany({ where: { id: { in: refs(["tiktok", "shopee", "instagram", "reseller", "pos"]) } } }),
    prisma.product.findMany({ select: { id: true, slug: true, nameId: true } }),
    localRefs.length ? fetchLocalOrders() : Promise.resolve([]),
  ]);

  // What was already part-paid (any date) is not counted again when the order turns Lunas.
  const partPaid = await installmentTotals(manualOrders.map((o) => o.id));
  const paidAt = new Map(payments.map((p) => [paymentKey(p.channel, p.orderRef), p.paidAt]));
  const sales = toSales(
    { exportOrders, localOrders: localOrders ?? [], manualOrders },
    products,
    new Set(paidAt.keys()),
  );

  // amount: what the buyer actually paid when it differs from the item value. bawanghunay.com
  // buyers transfer items + shipping, and shipping paid to the courier is booked as an "Ongkir"
  // expense, so the cash book must count the full transfer or the balance comes out too low.
  const detail = new Map<string, { label: string; method?: string | null; amount?: number }>();
  for (const o of exportOrders) detail.set(paymentKey("hunayshallots", o.id), { label: o.customerName });
  for (const o of localOrders ?? [])
    detail.set(paymentKey("bawanghunay", o.id), {
      label: o.customer?.name ?? o.id,
      method: o.paymentMethod,
      amount: typeof o.total === "number" && o.total > 0 ? o.total : undefined,
    });
  // TikTok Shop / Shopee pay out the order minus their fee: that is what reaches the bank.
  // The order total also holds shipping the buyer paid on top (reseller quotations).
  for (const o of manualOrders)
    detail.set(paymentKey(o.channel, o.id), {
      label: o.customerName || o.externalId,
      method: o.paymentMethod,
      amount: Math.max(o.total - o.platformFee - (partPaid.get(paymentKey(o.channel, o.id)) ?? 0), 0),
    });

  const instOrders = installments.length
    ? await prisma.marketplaceOrder.findMany({ where: { id: { in: [...new Set(installments.map((i) => i.orderRef))] } }, select: { id: true, customerName: true, externalId: true } })
    : [];
  const instLabel = new Map(instOrders.map((o) => [o.id, o.customerName || o.externalId]));
  const installmentRows: CashRow[] = installments.map((i) => ({
    key: `inst:${i.id}`,
    date: i.paidAt,
    type: "in" as const,
    category: SALES_CATEGORY,
    description: `${CHANNEL_SHORT[i.channel] ?? i.channel} · ${instLabel.get(i.orderRef) ?? i.orderRef} · DP / bayar sebagian`,
    amount: i.amount,
    accountId: i.accountId ?? defaults[routeFor(i.channel, null)] ?? null,
  }));

  const orderRows: CashRow[] = sales
    .filter((s) => s.paid && s.status !== "batal" && (detail.get(paymentKey(s.channel, s.orderRef))?.amount ?? s.value) > 0)
    .map((s) => {
      const key = paymentKey(s.channel, s.orderRef);
      const d = detail.get(key);
      const method = methodLabel(d?.method);
      return {
        key,
        date: paidAt.get(key)!,
        type: "in" as const,
        category: SALES_CATEGORY,
        description: `${CHANNEL_SHORT[s.channel] ?? s.channel} · ${d?.label ?? s.orderRef}${method ? ` · ${method}` : ""}`,
        amount: d?.amount ?? s.value,
        // Older payments have no account stored: use the current default for their route.
        accountId: paymentAccount.get(key) ?? defaults[routeFor(s.channel, d?.method)] ?? null,
      };
    });

  const entryRows: CashRow[] = entries.map((e) => ({
    key: `entry:${e.id}`,
    date: e.date,
    type: e.type === "out" ? "out" : "in",
    category: e.category,
    description: [entryText(e), e.createdBy && `oleh ${e.createdBy}`].filter(Boolean).join(" · "),
    amount: e.amount,
    entryId: e.id,
    accountId: e.accountId ?? defaults.manual ?? null,
    requestNumber: requestNumberOf(e.note),
  }));
  // Paying off a tempo purchase: the money leaves the account now (undone on the Hutang page).
  const debtRows: CashRow[] = vendorPayments.map((p) => ({
    key: `vpay:${p.id}`,
    date: p.date,
    type: "out" as const,
    category: VENDOR_PAYMENT_CATEGORY,
    description: [p.vendor, p.note, p.createdBy && `oleh ${p.createdBy}`].filter(Boolean).join(" · "),
    amount: p.amount,
    accountId: p.accountId ?? defaults.manual ?? null,
    requestNumber: requestNumberOf(p.note),
  }));

  return {
    rows: [...orderRows, ...installmentRows, ...entryRows, ...debtRows].sort((a, b) => a.date.getTime() - b.date.getTime()),
    localOk: localOrders !== null,
  };
}

/** Transfers between accounts dated before `end`. */
export async function getTransfers(end: Date) {
  await requirePermission("viewFinance");
  const from = await reportStart();
  return prisma.accountTransfer.findMany({ where: { date: { lt: end, ...(from ? { gte: from } : {}) } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
}

/** Hand-entered entries dated in [start, end), for the financial report. */
export async function getCashEntriesBetween(start: Date, end: Date) {
  await requirePermission("viewFinance");
  return prisma.cashEntry.findMany({ where: { date: { gte: clampStart(start, await reportStart()), lt: end } } });
}

export type CashEntryState = { ok: boolean; message: string; amount?: number; vendorId?: string | null } | null;

/**
 * One cash row; problems come back as a message instead of an error page. Not exported: the
 * forms save through addCashRows, which also runs the transfer / vendor checks.
 */
async function addCashEntry(_prev: CashEntryState, formData: FormData): Promise<CashEntryState> {
  const user = await requirePermission("recordCash");
  const isAdmin = user.role === "admin";
  // Finance (admin or the keuangan department): every category, any date, new vendors.
  // New stock items and products stay with the admin.
  const finance = isAdmin || user.role === "keuangan";
  const type = String(formData.get("type") ?? "");
  const category = String(formData.get("category") ?? "");
  const date = String(formData.get("date") ?? "");
  // The amount field may hold "1.250.000": keep digits only.
  let amount = Number(String(formData.get("amount") ?? "").replace(/\D/g, ""));
  if (!isCashType(type)) return { ok: false, message: "Pilih dulu: uang keluar atau uang masuk." };
  if (!categoriesFor(finance)[type].some((c) => c.name === category))
    return { ok: false, message: "Pilih kategorinya." };
  const today = toWibDate(new Date());
  if (!isDate(date) || date > today) return { ok: false, message: "Tanggal tidak valid atau di masa depan." };
  if (!finance && date < addDays(today, -STAFF_BACKDATE_DAYS))
    return { ok: false, message: `Tanggal paling lama ${STAFF_BACKDATE_DAYS} hari yang lalu. Hubungi admin untuk yang lebih lama.` };
  // amount is a 32-bit Int column: stay well under its 2.1 billion limit.
  const byUnit = formData.get("byUnit") === "1";
  if (!byUnit && (!Number.isFinite(amount) || amount <= 0)) return { ok: false, message: "Isi jumlah uangnya." };
  if (!byUnit && amount > 2_000_000_000) return { ok: false, message: "Jumlah terlalu besar (maksimal Rp 2 miliar per catatan)." };

  // Optional unit breakdown (e.g. 50 kg × Rp 30.000). The form already shows the total;
  // the server recomputes it so the two can never disagree.
  let quantity: number | null = null;
  let unit: string | null = null;
  let unitPrice: number | null = null;
  let material: { id: string; name: string; unit: string } | null = null;
  // Bahan baku / Kemasan bought per unit go into stock; a name not in stock yet becomes a new material.
  const item = String(formData.get("item") ?? "").trim().replace(/\s+/g, " ").slice(0, 60) || null;
  const vendor = String(formData.get("vendor") ?? "").trim().slice(0, 100) || null;
  const stockKind = type === "out" && byUnit ? STOCK_KIND[category] : undefined;
  const trade = type === "out" && category === TRADE_CATEGORY;
  if (trade && !byUnit) return { ok: false, message: "Isi jumlah pcs dan harga beli per pcs." };
  if (type === "out" && (category in STOCK_KIND || trade) && !vendor) return { ok: false, message: "Isi vendornya (beli dari siapa / toko apa)." };
  let newMaterial: { name: string; kind: string } | null = null;
  // Trading goods: the product (matched by name) gets the stock; a new name becomes a POS-only
  // product with the given selling price. HPP follows the latest purchase price.
  let product: { id: string; nameId: string } | null = null;
  let newProduct: { name: string; price: number } | null = null;
  if (byUnit) {
    quantity = parseQty(formData.get("quantity"));
    unitPrice = Number(String(formData.get("unitPrice") ?? "").replace(/\D/g, ""));
    unit = String(formData.get("unit") ?? "").trim().slice(0, 20) || null;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QTY) return { ok: false, message: "Isi jumlah barangnya." };
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 2_000_000_000)
      return { ok: false, message: "Isi harga per satuan." };
    if (stockKind) {
      if (!item) return { ok: false, message: "Isi nama barangnya (mis. Bawang merah) supaya masuk stok." };
      material = await prisma.material.findFirst({
        where: { kind: stockKind, isActive: true, name: { equals: item, mode: "insensitive" } },
        select: { id: true, name: true, unit: true },
      });
      if (material) unit = material.unit;
      else if (!isAdmin)
        return { ok: false, message: `"${item}" belum ada di daftar stok. Pilih dari daftar, atau minta admin mencatat pembelian pertamanya.` };
      else newMaterial = { name: item, kind: stockKind };
    }
    if (trade) {
      if (!item) return { ok: false, message: "Isi nama barangnya (mis. Air minum 600 ml)." };
      if (!Number.isInteger(quantity)) return { ok: false, message: "Jumlah barang dagangan harus bilangan bulat (pcs)." };
      product = await prisma.product.findFirst({ where: { nameId: { equals: item, mode: "insensitive" } }, select: { id: true, nameId: true } });
      if (!product) {
        if (!isAdmin) return { ok: false, message: `"${item}" belum ada di daftar produk. Pilih dari daftar, atau minta admin mencatat pembelian pertamanya.` };
        const price = Number(String(formData.get("sellPrice") ?? "").replace(/\D/g, ""));
        if (!Number.isFinite(price) || price <= 0 || price > 1_000_000_000) return { ok: false, message: "Barang baru: isi harga jualnya." };
        newProduct = { name: item, price };
      }
      unit = "pcs";
    }
    if (!unit) return { ok: false, message: "Isi satuannya (mis. kg, pcs)." };
    amount = Math.round(quantity * unitPrice);
    if (amount > 2_000_000_000) return { ok: false, message: "Total terlalu besar (maksimal Rp 2 miliar per catatan)." };
  }

  const note = String(formData.get("note") ?? "").trim().slice(0, 300) || null;
  if (looksLikeRequestNote(note)) return { ok: false, message: "Keterangan tidak boleh berisi \"Transfer PJ-…\": itu tanda pembayaran dari pengajuan Direktur." };
  // Paid from / into which account; empty = the default for hand entries.
  const accountIdRaw = String(formData.get("accountId") ?? "");
  const accountId = accountIdRaw
    ? (await prisma.account.findFirst({ where: { id: accountIdRaw, isActive: true }, select: { id: true } }))?.id
    : ((await getAccountDefaults()).manual ?? null);
  if (accountId === undefined) return { ok: false, message: "Akun tidak ditemukan." };
  // Bought on credit (tempo): no account is paid from; it becomes a debt to the vendor, due on dueDate.
  const dueRaw = String(formData.get("dueDate") ?? "");
  const tempo = Boolean(dueRaw);
  if (tempo) {
    if (type !== "out" || flowGroup(type, category) === "pendanaan" || category.startsWith("Selisih"))
      return { ok: false, message: "Tempo hanya untuk pembelian / biaya ke vendor." };
    if (!vendor) return { ok: false, message: "Pembelian tempo: pilih vendornya." };
    if (!isDate(dueRaw) || dueRaw < date || dueRaw > addDays(date, 365))
      return { ok: false, message: "Tanggal jatuh tempo harus antara tanggal nota dan 1 tahun sesudahnya." };
  }
  // Every transfer needs the director's approval: money out of a bank / e-wallet account is
  // requested on the Pengajuan page and booked when the director has paid it.
  if (type === "out" && !tempo && accountId) {
    const acc = await prisma.account.findUnique({ where: { id: accountId }, select: { type: true, name: true } });
    if (acc && acc.type !== "tunai")
      return {
        ok: false,
        message: `Uang keluar dari ${acc.name} (bank / e-wallet) wajib diajukan ke Direktur di Keuangan → Pengajuan. Di sini hanya pembayaran tunai atau tempo.`,
      };
  }
  // Vendors are only for money out. Same vendor = same name ignoring case, dots and spaces;
  // only the admin adds a new one (staff pick from the list, so no double entries).
  const vendorMatch =
    type === "out" && vendor
      ? (await prisma.vendor.findMany({ select: { id: true, name: true } })).find((v) => vendorKey(v.name) === vendorKey(vendor))
      : undefined;
  // New vendors are added in Data vendor only, where their bank details are required.
  if (type === "out" && vendor && !vendorMatch)
    return { ok: false, message: `Vendor "${vendor}" belum terdaftar. Tambahkan dulu di Kas → Data vendor (lengkap dengan rekening).` };
  const savedVendorId = await prisma.$transaction(async (tx) => {
    let vendorId: string | null = vendorMatch?.id ?? null;
    if (type === "out" && vendor && !vendorMatch)
      vendorId = (await tx.vendor.create({ data: { name: vendor, supplies: item }, select: { id: true } })).id;
    if (newProduct) {
      const base = newProduct.name.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-") || "barang";
      const taken = await tx.product.findUnique({ where: { slug: base }, select: { id: true } });
      product = await tx.product.create({
        data: {
          slug: taken ? `${base}-${Date.now().toString(36)}` : base,
          nameId: newProduct.name,
          nameEn: newProduct.name,
          price: newProduct.price,
          category: "dagangan",
          isActive: false, // not on the website; sold at the shop
          showInPos: true,
        },
        select: { id: true, nameId: true },
      });
    }
    if (product && quantity && unitPrice) {
      await tx.product.update({ where: { id: product.id }, data: { stock: { increment: quantity } } });
      await tx.productCost.upsert({ where: { productId: product.id }, update: { costPrice: unitPrice }, create: { productId: product.id, costPrice: unitPrice } });
    }
    if (newMaterial && unit)
      material = await tx.material.create({ data: { ...newMaterial, unit }, select: { id: true, name: true, unit: true } });
    const entry = await tx.cashEntry.create({
      data: {
        type,
        category,
        amount,
        date: startOf(date),
        note,
        createdBy: user.name,
        createdById: user.id,
        quantity,
        unit,
        unitPrice,
        materialId: material?.id ?? null,
        productId: product?.id ?? null,
        item: material?.name ?? product?.nameId ?? item,
        vendor,
        vendorId,
        accountId: tempo ? null : accountId,
        dueDate: tempo ? startOf(dueRaw) : null,
      },
    });
    if (material && quantity)
      await moveMaterial(tx, {
        materialId: material.id,
        quantity,
        reason: "beli",
        refType: "cash",
        refId: entry.id,
        date: startOf(date),
        note,
        createdBy: user.name,
      });
    return vendorId;
  });
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
  if (tempo) revalidatePath("/admin/hutang");
  if (vendor) revalidatePath("/admin/cash/vendor");
  if (product) {
    revalidatePath("/admin/stock");
    revalidatePath("/admin/pos");
    revalidatePath("/admin/products");
  }
  const saved = material as { name: string } | null;
  if (saved) revalidatePath("/admin/stock");
  const detail = entryText({ item: saved?.name ?? item, vendor, quantity, unit, unitPrice });
  await logActivity(
    "kas",
    tempo ? "beli tempo" : type === "out" ? "uang keluar" : "uang masuk",
    `${category} · ${formatIDR(amount)}${detail ? ` (${detail})` : ""} · tanggal ${date}${tempo ? ` · jatuh tempo ${dueRaw}` : ""}${saved || product ? " · stok bertambah" : ""}`,
    null,
    user,
  );
  return {
    ok: true,
    amount,
    vendorId: savedVendorId,
    message: `Tersimpan: ${tempo ? "Hutang (tempo)" : type === "out" ? "Uang keluar" : "Uang masuk"} · ${category} · ${formatIDR(amount)}${detail ? ` (${detail})` : ""}${
      saved ? ` · stok ${saved.name} bertambah ${quantity!.toLocaleString("id-ID")} ${unit}${newMaterial ? " (bahan baru)" : ""}` : ""
    }${product ? ` · stok ${(product as { nameId: string }).nameId} +${quantity} pcs${newProduct ? " (produk baru, tampil di POS)" : ""}, HPP ${formatIDR(unitPrice!)}` : ""}${tempo ? ` · jatuh tempo ${dueRaw}, kas belum berkurang` : ""}`,
  };
}

export async function deleteCashEntry(id: string): Promise<string | void> {
  await requireAdmin();
  const before = await prisma.cashEntry.findUnique({ where: { id } });
  const paidOff = await prisma.vendorPayment.count({ where: { cashEntryId: id } });
  if (paidOff) return `Pembelian tempo ini sudah dibayar ${paidOff}×. Hapus dulu pembayarannya di halaman Hutang.`;
  // A tempo purchase whose vendor has a transfer request waiting: the director would pay a debt that is gone.
  if (before?.dueDate) {
    const waiting = await prisma.paymentRequest.findMany({
      where: { kind: "transfer", vendorKey: debtKey(before), status: { in: ["diajukan", "disetujui"] } },
      select: { number: true },
    });
    if (waiting.length) return `Hutang vendor ini sedang diajukan ke Direktur (${waiting.map((w) => w.number).join(", ")}). Batalkan / tolak pengajuannya dulu.`;
  }
  // A purchase that added stock takes it back out (refused when that stock is already used).
  try {
    await prisma.$transaction(async (tx) => {
      await reverseMovements(tx, "cash", id);
      const entry = await tx.cashEntry.findUnique({ where: { id }, select: { productId: true, quantity: true } });
      if (entry?.productId && entry.quantity) await takeBackProductStock(tx, entry.productId, Math.round(entry.quantity));
      await tx.cashEntry.deleteMany({ where: { id } });
    });
  } catch (e) {
    if (isStockShortage(e)) return e.message;
    throw e;
  }
  revalidatePath("/admin/cash");
  revalidatePath("/admin/finance");
  revalidatePath("/admin/stock");
  if (before)
    await logActivity(
      "kas",
      "hapus",
      `${before.type === "out" ? "Uang keluar" : "Uang masuk"} ${before.category} · ${formatIDR(before.amount)} · ${entryText(before) || "-"} · tanggal ${toWibDate(before.date)} (dicatat ${before.createdBy ?? "-"})`,
      id,
    );
}

export type CashRowInput = {
  date: string;
  type: string;
  category: string;
  item?: string;
  quantity?: string;
  unit?: string;
  unitPrice?: string;
  amount?: string;
  accountId?: string;
  /** Tempo purchase: due date (yyyy-mm-dd); no account is paid from. */
  dueDate?: string;
  vendor?: string;
  note?: string;
  /** Quantity × price (stock purchases); otherwise `amount` is the total. Default: both filled. */
  byUnit?: boolean;
};

/**
 * Table entry (like a cash book): several rows saved at once, each through the same checks as
 * the single form (stock, vendor, staff limits). Returns one result per row, in order.
 *
 * `transfer`: the receipt is paid by bank transfer. Every transfer needs the director, so the rows
 * are saved as a debt to the vendor (tempo, due on the receipt date) and a transfer request for
 * their total is filed at once with the vendor's bank details (`request`).
 */
export async function addCashRows(
  rows: CashRowInput[],
  transfer = false,
): Promise<{ results: { ok: boolean; message: string }[]; request?: { ok: boolean; message: string } }> {
  await requirePermission(transfer ? "requestPayments" : "recordCash");
  const list = (Array.isArray(rows) ? rows : []).slice(0, 50);
  if (transfer) {
    const vendors = new Set(list.map((r) => vendorKey(String(r.vendor ?? ""))));
    const bad = { ok: false, message: "" };
    if (list.some((r) => r.type !== "out" || !r.dueDate || r.dueDate !== r.date) || vendors.size !== 1 || vendors.has(""))
      return { results: list.map(() => ({ ...bad, message: "Transfer bank: satu nota, satu vendor, uang keluar." })) };
    const name = vendorKey(String(list[0]?.vendor ?? ""));
    const v = (await prisma.vendor.findMany({ select: { name: true, bankName: true, bankAccount: true } })).find((x) => vendorKey(x.name) === name);
    if (v && (!v.bankName || !v.bankAccount))
      return {
        results: list.map(() => ({
          ...bad,
          message: `${v.name} tidak punya rekening (vendor tunai). Bayar tunai / Tempo, atau lengkapi rekeningnya di Data vendor.`,
        })),
      };
  }
  const results: { ok: boolean; message: string }[] = [];
  let total = 0;
  let vendorId: string | null = null;
  for (const r of list) {
    const fd = new FormData();
    const byUnit = r.byUnit ?? Boolean(String(r.quantity ?? "").trim() && String(r.unitPrice ?? "").trim());
    for (const [k, v] of Object.entries({
      date: r.date,
      type: r.type,
      category: r.category,
      item: r.item,
      vendor: r.vendor,
      note: r.note,
      accountId: r.accountId,
      amount: r.amount,
      quantity: r.quantity,
      unit: r.unit,
      unitPrice: r.unitPrice,
      dueDate: r.dueDate,
    }))
      fd.set(k, String(v ?? ""));
    if (byUnit) fd.set("byUnit", "1");
    const res = await addCashEntry(null, fd);
    if (res?.ok) {
      total += res.amount ?? 0;
      vendorId ??= res.vendorId ?? null;
    }
    results.push(res ? { ok: res.ok, message: res.message } : { ok: false, message: "Tidak tersimpan." });
  }
  if (!transfer || total <= 0) return { results };
  return { results, request: await requestVendorTransfer(vendorId, total, list) };
}

/** Files the transfer request for a receipt just saved as a vendor debt (see addCashRows). */
async function requestVendorTransfer(vendorId: string | null, amount: number, rows: CashRowInput[]): Promise<{ ok: boolean; message: string }> {
  const later = "Hutangnya sudah tercatat; ajukan transfernya dari Keuangan → Hutang.";
  const v = vendorId ? await prisma.vendor.findUnique({ where: { id: vendorId } }) : null;
  if (!v) return { ok: false, message: `Vendor tidak ditemukan. ${later}` };
  const bankAccount = decryptField(v.bankAccount);
  if (!v.bankName || !bankAccount)
    return { ok: false, message: `Rekening ${v.name} belum ada di Data Vendor. Lengkapi dulu, lalu ajukan dari Keuangan → Hutang (hutangnya sudah tercatat).` };
  const items = rows.map((r) => [r.item, r.quantity && r.unit ? `${r.quantity} ${r.unit}` : ""].filter(Boolean).join(" ")).filter(Boolean);
  const ref = rows.find((r) => r.note?.includes("Nota "))?.note?.match(/Nota [^·]+/)?.[0]?.trim();
  const fd = new FormData();
  for (const [k, val] of Object.entries({
    kind: "transfer",
    amount: String(amount),
    purpose: [`Pembelian ${v.name}`, ref, items.join(", ")].filter(Boolean).join(" · ").slice(0, 1000),
    vendorKey: v.id,
    payeeName: v.name,
    bankName: v.bankName,
    bankAccount,
    bankHolder: decryptField(v.bankHolder) ?? "",
  }))
    fd.set(k, val);
  const res = await createPaymentRequest(null, fd);
  return res?.ok ? res : { ok: false, message: `Pengajuan transfer belum dibuat: ${res?.message ?? "gagal"} ${later}` };
}
