// Categories for hand-entered cash book entries (/admin/cash).

export type CashType = "in" | "out";

export const CASH_CATEGORIES: Record<CashType, string[]> = {
  in: ["Modal / saldo awal", "Penjualan lain", "Lain-lain"],
  out: [
    "Bahan baku",
    "Kemasan",
    "Gaji / upah",
    "Ongkir",
    "Biaya platform",
    "Listrik / gas / air",
    "Operasional",
    "Prive (ambil pemilik)",
    "Lain-lain",
  ],
};

// Owner's capital paid in and money the owner takes out: admin-only, and not income or
// expense in the financial report.
export const CAPITAL = "Modal / saldo awal";
export const DRAWINGS = "Prive (ambil pemilik)";
export const ADMIN_ONLY = new Set([CAPITAL, DRAWINGS]);

/** Categories a role may record: everything for admin, the rest without owner-only ones. */
export function categoriesFor(isAdmin: boolean): Record<CashType, string[]> {
  if (isAdmin) return CASH_CATEGORIES;
  return {
    in: CASH_CATEGORIES.in.filter((c) => !ADMIN_ONLY.has(c)),
    out: CASH_CATEGORIES.out.filter((c) => !ADMIN_ONLY.has(c)),
  };
}

/** How many days back employees may date an entry (admin: any date). */
export const STAFF_BACKDATE_DAYS = 7;

export const isCashType = (v: string): v is CashType => v === "in" || v === "out";
