// Team roles and what each may do. Pages and server actions check these through
// requirePermission() in @/actions/auth; the nav and buttons use can() to hide what
// a role cannot use.

export type Role = "admin" | "produksi" | "kasir" | "gudang" | "keuangan" | "direktur";

export const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: "admin", label: "Admin", desc: "semua menu, termasuk pengaturan, tim, produk, PO Produksi, voucher dan quotation" },
  { value: "keuangan", label: "Keuangan", desc: "semua pembayaran: mencatat Kas (uang keluar & masuk), bayar hutang vendor, tandai Lunas & piutang, pindah dana, Data Vendor, laporan keuangan dan memeriksa Tutup Kasir" },
  { value: "direktur", label: "Direktur", desc: "hanya melihat: Dashboard, Kas, Piutang, Hutang, laporan penjualan & keuangan, Neraca, Stok, Pesanan, Produksi, Tutup Kasir dan Log Aktivitas" },
  { value: "produksi", label: "Produksi", desc: "Pesanan, Pelanggan, Penawaran, Produk, Stok (produk, bahan baku, hasil produksi, kemasan), mengerjakan PO Produksi dan mencatat goreng" },
  { value: "kasir", label: "Kasir", desc: "POS (penjualan langsung) dan tutup kasir, pesanan TikTok Shop/Shopee, mengisi no. HP pembeli dan melihat Pelanggan, melihat Stok" },
  { value: "gudang", label: "Gudang", desc: "update Stok (produk, bahan baku, hasil produksi, kemasan), melihat Pesanan dan PO Produksi" },
];

const PERMISSIONS = {
  viewOrders: ["admin", "produksi", "kasir", "gudang", "keuangan", "direktur"],
  changeOrderStatus: ["admin", "produksi"],
  recordManualOrders: ["admin", "produksi", "kasir"],
  // Selling at the POS screen: cashier accounts only, so every till sale has a cashier name.
  usePos: ["kasir"],
  // Tutup kasir: the cashier closes the day; the admin can close a missed day.
  closeCash: ["admin", "kasir"],
  // See the Tutup Kasir page; admin, finance and director also see every receipt per cashier.
  viewClosing: ["admin", "kasir", "keuangan", "direktur"],
  // Fill in / fix the buyer's name and phone on a TikTok/Shopee/POS order, and see the Pelanggan list.
  editCustomer: ["admin", "produksi", "kasir"],
  // Money: only the finance department (and the admin) pays, receives and records cash.
  markPaid: ["admin", "keuangan"],
  recordCash: ["admin", "keuangan"],
  manageFinance: ["admin", "keuangan"],
  // Reading the books: cash, receivables, payables, sales, profit, balance sheet, vendors.
  viewFinance: ["admin", "keuangan", "direktur"],
  // Payment requests: finance (or admin) asks, the director approves and pays every transfer.
  // When no active director account exists yet, the admin approves (see canApprovePayments).
  requestPayments: ["admin", "keuangan"],
  approvePayments: ["direktur"],
  viewDashboard: ["admin", "keuangan", "direktur"],
  viewLog: ["admin", "direktur"],
  inquiries: ["admin", "produksi"],
  products: ["admin", "produksi"],
  viewStock: ["admin", "produksi", "kasir", "gudang", "keuangan", "direktur"],
  editStock: ["admin", "produksi", "gudang"],
  // Production orders (PO): admin issues them, production packs them and marks them done.
  viewProduction: ["admin", "produksi", "gudang", "direktur"],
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
  if (role === "admin" || role === "direktur") return "/admin";
  if (role === "keuangan") return "/admin/cash";
  if (role === "kasir") return "/admin/pos";
  if (role === "gudang") return "/admin/stock";
  return "/admin/orders";
}
