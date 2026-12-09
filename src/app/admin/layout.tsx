import Link from "next/link";
import Image from "next/image";
import { getCurrentUser, keepAlive, logoutAction } from "@/actions/auth";
import IdleGuard from "@/components/admin/IdleGuard";
import { can, homeFor, roleLabel, type Role } from "@/lib/roles";
import AdminNav from "@/components/admin/AdminNav";
import { prisma } from "@/lib/prisma";
import { getGoLive } from "@/lib/golive";
import { formatWibDate } from "@/lib/period";

type Nav = { href: string; label: string; roles: Role[]; more?: true; match?: string[] };

// Daily pages stay in the bar; "more" items go under "Lainnya" to keep the menu short.
const NAV: Nav[] = [
  { href: "/admin", label: "Dashboard", roles: ["admin"] },
  { href: "/admin/orders", label: "Pesanan", roles: ["admin", "produksi", "kasir", "gudang"] },
  { href: "/admin/customers", label: "Pelanggan", roles: ["admin", "produksi", "kasir"] },
  { href: "/admin/stock", label: "Stok", roles: ["admin", "produksi", "kasir", "gudang"] },
  { href: "/admin/production", label: "Produksi", roles: ["admin", "produksi", "gudang"] },
  // Penjualan, Kas & Arus Kas and Laba Rugi are tabs of one menu (FinanceTabs).
  { href: "/admin/cash", label: "Keuangan", roles: ["admin"], match: ["/admin/reports", "/admin/finance", "/admin/neraca", "/admin/piutang"] },
  { href: "/admin/cash", label: "Catat Kas", roles: ["produksi", "kasir", "gudang"] },
  { href: "/admin/products", label: "Produk", roles: ["admin", "produksi"], more: true },
  { href: "/admin/inquiries", label: "Penawaran Ekspor", roles: ["admin", "produksi"], more: true },
  { href: "/admin/quotation", label: "Quotation", roles: ["admin"], more: true },
  { href: "/admin/blog", label: "Blog", roles: ["admin"], more: true },
  { href: "/admin/videos", label: "Video", roles: ["admin"], more: true },
  { href: "/admin/users", label: "Tim", roles: ["admin"], more: true },
  { href: "/admin/log", label: "Log Aktivitas", roles: ["admin"], more: true },
  { href: "/admin/settings", label: "Pengaturan", roles: ["admin"], more: true },
  { href: "/", label: "Lihat Website ↗", roles: ["admin", "produksi", "kasir", "gudang"], more: true },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  // Login page (no session): no admin nav.
  if (!user) return <div className="min-h-screen bg-gray-50">{children}</div>;
  // Each page view counts as activity: extend the session (it ends after 30 min idle).
  await keepAlive();
  const items = NAV.filter((n) => n.roles.includes(user.role));
  // POs waiting to be started: badge on Produksi, and a browser notification for the team.
  const newPos = can(user.role, "viewProduction")
    ? await prisma.productionOrder.count({ where: { status: "baru" } }).catch(() => 0)
    : null;
  const goLive = await getGoLive();

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="print:hidden bg-green-800 text-white px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href={homeFor(user.role)} className="flex items-center gap-2">
            <Image src="/hunay_logo.png" alt="Hunay" width={36} height={36} className="rounded-md" />
            <span className="font-bold text-lg">Admin</span>
          </Link>
          <AdminNav
            main={items.filter((n) => !n.more).map(({ href, label, match }) => ({ href, label, match }))}
            more={items.filter((n) => n.more).map(({ href, label, match }) => ({ href, label, match }))}
            recordHref={can(user.role, "recordManualOrders") ? "/admin/pos" : undefined}
            newPos={newPos}
            notifyPos={can(user.role, "workProduction")}
          />
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-green-200">
            {user.name} · {roleLabel(user.role)}
          </span>
          <form action={logoutAction}>
            <button type="submit" className="text-green-200 hover:text-white transition">
              Keluar
            </button>
          </form>
        </div>
      </nav>
      {!goLive.live && (
        <div className="print:hidden bg-amber-100 text-amber-900 text-sm px-6 py-1.5 text-center">
          🧪 Mode uji coba · pembukuan resmi mulai {formatWibDate(goLive.date)}
          {user.role === "admin" && (
            <Link href="/admin/settings" className="ml-2 underline">
              atur
            </Link>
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
