// Team roles and what each may do. Pages and server actions check these through
// requirePermission() in @/actions/auth; the nav and buttons use can() to hide what
// a role cannot use.

export type Role = "admin" | "produksi" | "kasir" | "gudang";

export const ROLES: { value: Role; label: string; desc: string }[] = [
  { value: "admin", label: "Admin", desc: "semua menu termasuk Dashboard, Laporan Penjualan, dan tanda Lunas" },
  { value: "produksi", label: "Produksi", desc: "Pesanan, Penawaran, Produk, dan Stok" },
  { value: "kasir", label: "Kasir", desc: "mencatat penjualan langsung (POS) dan pesanan TikTok Shop/Shopee, melihat Stok" },
  { value: "gudang", label: "Gudang", desc: "update Stok dan melihat Pesanan untuk menyiapkan barang" },
];

const PERMISSIONS = {
  viewOrders: ["admin", "produksi", "kasir", "gudang"],
  changeOrderStatus: ["admin", "produksi"],
  recordManualOrders: ["admin", "produksi", "kasir"],
  markPaid: ["admin"],
  inquiries: ["admin", "produksi"],
  products: ["admin", "produksi"],
  viewStock: ["admin", "produksi", "kasir", "gudang"],
  editStock: ["admin", "produksi", "gudang"],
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
  if (role === "kasir") return "/admin/orders/new";
  if (role === "gudang") return "/admin/stock";
  return "/admin/orders";
}
