// Kode barang: a short code per product (BM-001) and per material (KM-001), shown in lists, the
// POS search, stock pages and documents. Typed by hand or, when left empty, given the next free
// number for the category / kind. Pure: client components may import it.

/** Prefix of a product code, by category. */
export const PRODUCT_CODE_PREFIX: Record<string, string> = {
  "bawang-merah": "BM",
  "bawang-putih": "BP",
  sambal: "SB",
  dagangan: "DG",
  paket: "PK",
};

/** Prefix of a material code, by kind. */
export const MATERIAL_CODE_PREFIX: Record<string, string> = {
  bahan_baku: "BB",
  hasil_produksi: "HP",
  kemasan: "KM",
};

export const productCodePrefix = (category: string) => PRODUCT_CODE_PREFIX[category] ?? "PR";
export const materialCodePrefix = (kind: string) => MATERIAL_CODE_PREFIX[kind] ?? "BH";

export const ITEM_CODE_MAX = 20;

/** Typed code → upper case, letters, digits, "-" and "." only. Empty → "" (generate one). */
export function normalizeItemCode(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9.-]/g, "")
    .slice(0, ITEM_CODE_MAX);
}

/** "BM-001" style: prefix and a 3-digit (or longer) number. */
export const formatItemCode = (prefix: string, n: number) => `${prefix}-${String(n).padStart(3, "0")}`;
