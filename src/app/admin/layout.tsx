import Link from "next/link";
import Image from "next/image";
import { getCurrentUser, keepAlive } from "@/actions/auth";
import LogoutButton from "@/components/admin/LogoutButton";
import IdleGuard from "@/components/admin/IdleGuard";
import { can, homeFor, roleLabel, type Role } from "@/lib/roles";
import AdminNav, { type NavEntry } from "@/components/admin/AdminNav";
import DarkModeToggle, { DARK_MODE_SCRIPT } from "@/components/admin/DarkModeToggle";
import { prisma } from "@/lib/prisma";
import { getGoLive } from "@/lib/golive";
import { TWO_FACTOR_OFFERED } from "@/lib/two-factor";
import { formatWibDate } from "@/lib/period";
import { getStockAlerts } from "@/lib/stock-alerts";
import { ensureItemCodes } from "@/lib/item-code-server";

type Item = { href: string; label: string; roles: Role[]; match?: string[] };
type Entry = Item | { label: string; adminLabel?: string; roles: Role[]; children: Item[] };

const ALL: Role[] = ["admin", "produksi", "kasir", "gudang", "keuangan", "direktur"];
// Finance department and the director (read only) see the books; the admin sees everything.
const BOOKS: Role[] = ["admin", "keuangan", "direktur"];

// Menu in the order the work flows: sell → produce → stock → money → settings. Groups open as a
// dropdown; a group with one item for a role shows as a plain link. The POS button sits apart.
const NAV: Entry[] = [
  { href: "/admin", label: "Dashboard", roles: BOOKS },
  {
    label: "Penjualan",
    roles: ALL,
    children: [
      { href: "/admin/orders", label: "Pesanan", roles: ALL },
      { href: "/admin/quotation", label: "Quotation", roles: ["admin"] },
      { href: "/admin/ekspor", label: "Dokumen Ekspor (USD)", roles: ["admin"] },
      { href: "/admin/voucher", label: "Voucher", roles: ["admin"] },
      { href: "/admin/pos/tutup", label: "Tutup Kasir", roles: BOOKS },
      { href: "/admin/customers", label: "Pelanggan", roles: ["admin", "kasir", "keuangan"] },
      { href: "/admin/inquiries", label: "Permintaan Ekspor (RFQ)", roles: ["admin", "produksi"] },
    ],
  },
  { href: "/admin/production", label: "Produksi", roles: ["admin", "produksi", "gudang", "direktur"] },
  {
    label: "Stok",
    roles: ALL,
    children: [
      { href: "/admin/stock", label: "Stok barang", roles: ALL },
      { href: "/admin/stock/permintaan", label: "Permintaan stok", roles: ["admin", "produksi", "kasir", "gudang", "keuangan"] },
      { href: "/admin/stock/opname", label: "Stock Opname", roles: ["admin", "produksi", "gudang"] },
      { href: "/admin/stock/awal", label: "Stok Awal", roles: ["admin"] },
    ],
  },
  {
    label: "Keuangan",
    roles: BOOKS,
    children: [
      { href: "/admin/cash", label: "Kas (catat & buku kas)", roles: BOOKS },
      { href: "/admin/piutang", label: "Piutang", roles: BOOKS },
      { href: "/admin/pencairan", label: "Pencairan marketplace", roles: BOOKS },
      { href: "/admin/hutang", label: "Hutang", roles: BOOKS },
      { href: "/admin/pengajuan", label: "Pengajuan pembayaran", roles: BOOKS },
      { href: "/admin/invoice", label: "Invoice", roles: BOOKS },
      { href: "/admin/reports", label: "Laporan Penjualan", roles: BOOKS },
      { href: "/admin/finance", label: "Laba Rugi", roles: BOOKS },
      { href: "/admin/neraca", label: "Neraca", roles: BOOKS },
      { href: "/admin/cash/vendor", label: "Data Vendor", roles: BOOKS },
      { href: "/admin/cash/akun", label: "Akun Kas, Bank & QRIS", roles: ["admin"] },
    ],
  },
  {
    label: "Lainnya",
    adminLabel: "Pengaturan",
    roles: ALL,
    children: [
      { href: "/admin/products", label: "Produk", roles: ["admin", "produksi"] },
      { href: "/admin/users", label: "Tim", roles: ["admin"] },
      { href: "/admin/log", label: "Log Aktivitas", roles: ["admin", "direktur"] },
      { href: "/admin/settings", label: "Pengaturan", roles: ["admin"] },
      { href: "/admin/blog", label: "Blog", roles: ["admin"] },
      { href: "/admin/videos", label: "Video", roles: ["admin"] },
      { href: "/", label: "Lihat Website ↗", roles: ALL },
    ],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  // Login page (no session): no admin nav.
  if (!user) return <div className="min-h-screen bg-gray-50">{children}</div>;
  // Each page view counts as activity: extend the session (it ends after 30 min idle).
  await keepAlive();
  // Products and materials made before kode barang existed get one (once per server start).
  await ensureItemCodes();
  // What this role sees: groups keep only their allowed items; a single item becomes a plain link.
  const entries = NAV.filter((n) => n.roles.includes(user.role)).flatMap((n): NavEntry[] => {
    if (!("children" in n)) return [{ href: n.href, label: n.label, match: n.match }];
    const children = n.children.filter((c) => c.roles.includes(user.role)).map(({ href, label, match }) => ({ href, label, match }));
    if (children.length === 0) return [];
    if (children.length === 1) return children;
    return [{ label: user.role === "admin" && n.adminLabel ? n.adminLabel : n.label, children }];
  });
  // POs waiting to be started: badge on Produksi, and a browser notification for the team.
  const newPos = can(user.role, "viewProduction")
    ? await prisma.productionOrder.count({ where: { status: "baru" } }).catch(() => 0)
    : null;
  const goLive = await getGoLive();
  // Low-stock reminders for whoever acts on them (no warehouse keeper yet).
  const stockAlerts = await getStockAlerts(user.role).catch(() => []);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Dark mode before the first paint, so the page does not flash white at night. */}
      <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      <nav data-admin-nav className="print:hidden bg-green-800 text-white px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href={homeFor(user.role)} className="flex items-center gap-2">
            <Image src="/hunay_logo.png" alt="Hunay" width={36} height={36} className="rounded-md" />
            <span className="font-bold text-lg">Admin</span>
          </Link>
          <AdminNav
            entries={entries}
            recordHref={can(user.role, "usePos") ? "/admin/pos" : undefined}
            newPos={newPos}
            notifyPos={can(user.role, "workProduction")}
          />
        </div>
        <div className="flex items-center gap-4 text-sm">
          <DarkModeToggle />
          {TWO_FACTOR_OFFERED ? (
            <Link href="/admin/keamanan" className="text-green-200 hover:text-white hover:underline" title="Keamanan akun: login 2 langkah">
              {user.name} · {roleLabel(user.role)}
            </Link>
          ) : (
            <span className="text-green-200">
              {user.name} · {roleLabel(user.role)}
            </span>
          )}
          <LogoutButton />
        </div>
      </nav>
      {stockAlerts.length > 0 && (
        <div className="print:hidden border-b border-red-200 bg-red-50 px-6 py-1.5 text-sm">
          <span className="font-semibold text-red-800">⚠ Stok perlu tindakan:</span>{" "}
          {stockAlerts.map((a, i) => (
            <span key={a.key}>
              {i > 0 && <span className="text-red-300"> · </span>}
              <Link href={a.href} className={`underline ${a.tone === "red" ? "text-red-700 font-semibold" : "text-amber-800"}`}>
                {a.text}
              </Link>
            </span>
          ))}
        </div>
      )}
      {!goLive.live && (
        <div className="print:hidden bg-amber-100 text-amber-900 text-sm px-6 py-1.5 text-center">
          🧪 Mode uji coba · pembukuan resmi mulai {formatWibDate(goLive.date)}
          {user.role === "admin" && (
            <>
              <Link href="/admin/settings" className="ml-2 underline">
                atur
              </Link>
              <Link href="/admin/settings/golive" className="ml-2 underline">
                daftar periksa go-live
              </Link>
            </>
          )}
        </div>
      )}
      <IdleGuard />
      <main className="container mx-auto px-6 py-8 max-w-6xl print:p-0 print:max-w-none">{children}</main>
      <footer className="print:hidden container mx-auto px-6 pb-6 max-w-6xl text-xs text-gray-400">
        Versi {process.env.APP_VERSION} · build {process.env.BUILD_TIME} WIB
      </footer>
    </div>
  );
}
