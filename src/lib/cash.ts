// Categories for hand-entered cash book entries (/admin/cash), with the cash flow group each
// belongs to and a short example shown in the entry form.

export type CashType = "in" | "out";
/** Cash flow statement sections: operating, investing, financing. */
export type FlowGroup = "operasi" | "investasi" | "pendanaan";

type CategoryInfo = { name: string; type: CashType; group: FlowGroup; hint: string; adminOnly?: boolean };

export const CATEGORIES: CategoryInfo[] = [
  { type: "out", name: "Bahan baku", group: "operasi", hint: "bawang merah, bawang putih, minyak goreng" },
  { type: "out", name: "Kemasan", group: "operasi", hint: "toples, pouch, stiker, kardus" },
  { type: "out", name: "Barang dagangan", group: "operasi", hint: "air minum, kerupuk, barang yang dibeli lalu dijual lagi tanpa diolah" },
  { type: "out", name: "Gaji / upah", group: "operasi", hint: "gaji karyawan, upah harian" },
  { type: "out", name: "Ongkir", group: "operasi", hint: "bayar kurir, kirim paket" },
  { type: "out", name: "Biaya platform", group: "operasi", hint: "iklan, langganan, biaya lain (potongan per pesanan dicatat di pesanannya)" },
  { type: "out", name: "Listrik / gas / air", group: "operasi", hint: "token listrik, tabung gas, PDAM" },
  { type: "out", name: "Operasional", group: "operasi", hint: "bensin, perbaikan kecil, alat tulis" },
  { type: "out", name: "Lain-lain", group: "operasi", hint: "pengeluaran lain" },
  { type: "out", name: "Peralatan / mesin", group: "investasi", hint: "wajan besar, spinner, sealer, timbangan", adminOnly: true },
  { type: "out", name: "Bayar pinjaman", group: "pendanaan", hint: "cicilan atau pelunasan pinjaman", adminOnly: true },
  { type: "out", name: "Prive (ambil pemilik)", group: "pendanaan", hint: "uang usaha diambil untuk pribadi", adminOnly: true },
  { type: "in", name: "Penjualan lain", group: "operasi", hint: "penjualan yang tidak dicatat di menu Pesanan" },
  { type: "in", name: "Lain-lain", group: "operasi", hint: "pemasukan lain" },
  // Booked automatically by Tutup Kasir (POS end of day); not picked by hand.
  { type: "out", name: "Selisih kas kurang", group: "operasi", hint: "uang di laci kurang dari catatan (dari Tutup Kasir)", adminOnly: true },
  { type: "in", name: "Selisih kas lebih", group: "operasi", hint: "uang di laci lebih dari catatan (dari Tutup Kasir)", adminOnly: true },
  { type: "in", name: "Modal / saldo awal", group: "pendanaan", hint: "modal pemilik, atau saldo kas saat mulai mencatat", adminOnly: true },
  { type: "in", name: "Pinjaman diterima", group: "pendanaan", hint: "pinjaman bank / koperasi yang cair", adminOnly: true },
];

/** Category names per direction, e.g. CASH_CATEGORIES.out. */
export const CASH_CATEGORIES: Record<CashType, string[]> = {
  in: CATEGORIES.filter((c) => c.type === "in").map((c) => c.name),
  out: CATEGORIES.filter((c) => c.type === "out").map((c) => c.name),
};

// Owner's capital paid in and money the owner takes out: shown separately in the financial report.
export const CAPITAL = "Modal / saldo awal";
export const DRAWINGS = "Prive (ambil pemilik)";
export const EQUIPMENT = "Peralatan / mesin";
export const LOAN_IN = "Pinjaman diterima";
export const LOAN_OUT = "Bayar pinjaman";
export const ADMIN_ONLY = new Set(CATEGORIES.filter((c) => c.adminOnly).map((c) => c.name));

/** Orders marked Lunas are booked as this operating cash-in category. */
export const SALES_CATEGORY = "Penjualan";

/** Paying a vendor for a purchase bought on credit (tempo); booked from the Hutang page. */
export const VENDOR_PAYMENT_CATEGORY = "Bayar hutang vendor";

/** Days of credit in a vendor's payment terms: "Tempo 14 hari" → 14; none → null. */
export function termDays(paymentTerms: string | null | undefined): number | null {
  const m = String(paymentTerms ?? "").match(/(\d{1,3})\s*(hari|hr|h\b)/i);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 365 ? n : null;
}

/** Cash flow group of an entry. Unknown categories (renamed later) count as operating. */
export function flowGroup(type: CashType, category: string): FlowGroup {
  return CATEGORIES.find((c) => c.type === type && c.name === category)?.group ?? "operasi";
}

/** Categories a role may record, with hints: everything for admin, the rest without owner-only ones. */
export function categoriesFor(isAdmin: boolean): Record<CashType, CategoryInfo[]> {
  const allowed = CATEGORIES.filter((c) => isAdmin || !c.adminOnly);
  return { in: allowed.filter((c) => c.type === "in"), out: allowed.filter((c) => c.type === "out") };
}

/** How many days back employees may date an entry (admin: any date). */
export const STAFF_BACKDATE_DAYS = 7;

export const isCashType = (v: string): v is CashType => v === "in" || v === "out";

/** Trading goods: bought and sold as they are; the purchase adds to the product's stock. */
export const TRADE_CATEGORY = "Barang dagangan";

/** Purchases in these categories go into stock (Material.kind); new item names create the material. */
export const STOCK_KIND: Record<string, "bahan_baku" | "kemasan"> = { "Bahan baku": "bahan_baku", Kemasan: "kemasan" };

type EntryInfo = { item?: string | null; vendor?: string | null; note?: string | null; quantity: number | null; unit: string | null; unitPrice: number | null };

/** "Bawang merah 10 kg × Rp 20.000 · dari Toko Makmur · catatan" for the cash book. */
export function entryText(e: EntryInfo): string {
  const qty = e.quantity != null && e.unit ? `${e.quantity.toLocaleString("id-ID")} ${e.unit}` : "";
  const price = qty && e.unitPrice != null ? ` × Rp ${e.unitPrice.toLocaleString("id-ID")}` : "";
  const what = [e.item, qty && qty + price].filter(Boolean).join(" ");
  return [what, e.vendor && `dari ${e.vendor}`, e.note].filter(Boolean).join(" · ");
}

/**
 * "PJ-261213-01" from a note written when the director pays a request ("Transfer PJ-…" /
 * "Kas harian PJ-…"). Vendor payments put the purchase text first, so the mark may follow " · ".
 */
export function requestNumberOf(note: string | null | undefined): string | undefined {
  return note?.match(/(?:^|· )(?:Transfer|Kas harian) (PJ-[\w-]+)/)?.[1];
}

/** Hand-typed notes may not look like a paid request (that mark locks undo to the admin and shows the 🏦 badge). */
export function looksLikeRequestNote(note: string | null | undefined): boolean {
  return /(?:transfer|kas harian)\s+pj-/i.test(note ?? "");
}

/** Categories a bank transfer request (not for a vendor debt) may have: costs, owner and loan payments. */
export const TRANSFER_CATEGORIES = CATEGORIES.filter(
  (c) => c.type === "out" && !["Bahan baku", "Kemasan", "Barang dagangan"].includes(c.name) && !c.name.startsWith("Selisih"),
).map((c) => c.name);
