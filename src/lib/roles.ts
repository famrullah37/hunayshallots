// Team roles and what each may do. Pages and server actions check these through
// requirePermission() in @/actions/auth; the nav and buttons use can() to hide what
// a role cannot use.

export type Role = "admin" | "produksi" | "kasir" | "gudang" | "keuangan" | "direktur";

export const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: "admin", label: "Admin", desc: "semua menu: pengaturan, tim, produk, PO Produksi, voucher, quotation, POS, permintaan stok, keuangan dan persetujuan pembayaran" },
  { value: "keuangan", label: "Keuangan", desc: "semua pembayaran: mencatat Kas (uang keluar & masuk), bayar hutang vendor, tandai Lunas & piutang, pindah dana, Data Vendor, laporan keuangan dan memeriksa Tutup Kasir" },
  { value: "direktur", label: "Direktur", desc: "hanya melihat: Dashboard, Kas, Piutang, Hutang, laporan penjualan & keuangan, Neraca, Stok, Pesanan, Produksi, Tutup Kasir dan Log Aktivitas" },
  { value: "produksi", label: "Produksi", desc: "mengerjakan PO Produksi dan mencatat goreng, Produk, Stok (produk, bahan baku, hasil produksi, kemasan), melihat Pesanan, Pelanggan, Permintaan Ekspor" },
  { value: "kasir", label: "Kasir", desc: "POS (penjualan langsung) dan tutup kasir, memproses & mengirim semua pesanan (termasuk website: status, no. resi, label), pesanan TikTok Shop/Shopee, Pelanggan, permintaan stok ke admin, melihat Stok" },
  { value: "gudang", label: "Gudang", desc: "update Stok (produk, bahan baku, hasil produksi, kemasan), melihat Pesanan dan PO Produksi" },
];

// The admin is the highest role and has every permission (every menu).
const PERMISSIONS = {
  viewOrders: ["admin", "produksi", "kasir", "gudang", "keuangan", "direktur"],
  // Processing and shipping orders (status, tracking number, label): the cashier does it;
  // production works on POs.
  changeOrderStatus: ["admin", "kasir"],
  recordManualOrders: ["admin", "produksi", "kasir"],
  // Selling at the POS screen: the cashier, and the admin (the admin has every menu).
  usePos: ["admin", "kasir"],
  // Tutup kasir: the cashier closes the day; the admin can close a missed day.
  closeCash: ["admin", "kasir"],
  // See the Tutup Kasir page; admin, finance and director also see every receipt per cashier.
  viewClosing: ["admin", "kasir", "keuangan", "direktur"],
  // Fill in / fix the buyer's name and phone on a TikTok/Shopee/POS order, and see the Pelanggan list.
  editCustomer: ["admin", "kasir"],
  // Buyers' phone numbers and addresses (orders, labels, Pelanggan, Piutang): only who ships,
  // bills or runs the shop. Production, warehouse and the director see orders without them.
  viewBuyerContact: ["admin", "kasir", "keuangan"],
  // Money: only the finance department (and the admin) pays, receives and records cash.
  markPaid: ["admin", "keuangan"],
  recordCash: ["admin", "keuangan"],
  manageFinance: ["admin", "keuangan"],
  // Reading the books: cash, receivables, payables, sales, profit, balance sheet, vendors.
  viewFinance: ["admin", "keuangan", "direktur"],
  // Invoices for buyers: made by finance or the admin; the director reads them.
  manageInvoices: ["admin", "keuangan"],
  // Payment requests: finance (or admin) asks, the director approves and pays every transfer.
  // The admin is the highest role and may approve as well.
  requestPayments: ["admin", "keuangan"],
  approvePayments: ["admin", "direktur"],
  // Ask the admin for stock of a packed product (small team: cashier, warehouse, finance);
  // the admin answers with a PO or declines.
  requestStock: ["admin", "kasir", "gudang", "keuangan"],
  viewStockRequests: ["admin", "produksi", "kasir", "gudang", "keuangan"],
  // Production receives stock requests: turns them into a PO it then packs, or declines them.
  handleStockRequests: ["admin", "produksi"],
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
