// Team roles and what each may do. Pages and server actions check these through
// requirePermission() in @/actions/auth; the nav and buttons use can() to hide what
// a role cannot use.

export type Role = "admin" | "produksi" | "kasir" | "gudang";

export const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: "admin", label: "Admin", desc: "semua menu termasuk Dashboard, membuat PO Produksi, Laporan Penjualan, saldo dan Laporan Kas, Laporan Keuangan, dan tanda Lunas" },
  { value: "produksi", label: "Produksi", desc: "Pesanan, Pelanggan, Penawaran, Produk, Stok (produk, bahan baku, hasil produksi, kemasan), mengerjakan PO Produksi dan mencatat goreng, mencatat Kas" },
  { value: "kasir", label: "Kasir", desc: "mencatat penjualan langsung (POS) dan pesanan TikTok Shop/Shopee, mengisi no. HP pembeli dan melihat Pelanggan, melihat Stok, mencatat Kas" },
  { value: "gudang", label: "Gudang", desc: "update Stok (produk, bahan baku, hasil produksi, kemasan), melihat Pesanan dan PO Produksi, mencatat Kas" },
];

const PERMISSIONS = {
  viewOrders: ["admin", "produksi", "kasir", "gudang"],
  changeOrderStatus: ["admin", "produksi"],
  recordManualOrders: ["admin", "produksi", "kasir"],
  // Selling at the POS screen: cashier accounts only, so every till sale has a cashier name.
  usePos: ["kasir"],
  // Tutup kasir: the cashier closes the day; the admin can review and close a missed day.
  closeCash: ["admin", "kasir"],
  // Fill in / fix the buyer's name and phone on a TikTok/Shopee/POS order, and see the Pelanggan list.
  editCustomer: ["admin", "produksi", "kasir"],
  markPaid: ["admin"],
  inquiries: ["admin", "produksi"],
  products: ["admin", "produksi"],
  viewStock: ["admin", "produksi", "kasir", "gudang"],
  editStock: ["admin", "produksi", "gudang"],
  // Record cash in/out; balances, the full cash book, deleting and the financial report stay admin-only.
  recordCash: ["admin", "produksi", "kasir", "gudang"],
  // Production orders (PO): admin issues them, production packs them and marks them done.
  viewProduction: ["admin", "produksi", "gudang"],
  createProductionOrder: ["admin"],
  workProduction: ["admin", "produksi"],
  // Add / rename materials and set packing recipes; stock changes use editStock.
  manageMaterials: ["admin"],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as Role[]).includes(role);
}

export function isRole(value: unknown): value is Role {
  return ROLES.some((r) => r.value === value);
}

export const roleLabel = (role: Role) => ROLES.find((r) => r.value === role)?.label ?? role;

/** Where each role lands after login, or when it opens a page it may not use. */
export function homeFor(role: Role): string {
  if (role === "admin") return "/admin";
  if (role === "kasir") return "/admin/pos";
  if (role === "gudang") return "/admin/stock";
  return "/admin/orders";
}
