import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { requirePermission } from "@/actions/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pelanggan | Hunay Admin" };

// Customer list built from orders: nothing is entered by hand. One row per phone number,
// so orders without a number (often TikTok/Shopee, which hide it) are not listed.

type Group = "tiktok" | "instagram" | "online" | "offline";
const GROUPS: { value: Group; label: string; className: string }[] = [
  { value: "tiktok", label: "🎵 TikTok", className: "bg-gray-900 text-white" },
  { value: "instagram", label: "📸 Instagram", className: "bg-pink-50 text-pink-700" },
  { value: "online", label: "🌐 Online", className: "bg-blue-50 text-blue-700" },
  { value: "offline", label: "🏪 Offline", className: "bg-emerald-50 text-emerald-700" },
];
const GROUP_OF: Record<string, Group> = {
  tiktok: "tiktok",
  shopee: "online",
  instagram: "instagram",
  hunayshallots: "online",
  bawanghunay: "online",
  pos: "offline",
  reseller: "offline",
};
const CANCELLED = ["batal"];

type Customer = {
  phone: string; // as typed in the latest order
  waDigits: string;
  name: string;
  groups: Set<Group>;
  orders: number;
  total: number;
  last: Date;
};

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const date = (d: Date) => d.toLocaleDateString("id-ID", { dateStyle: "medium" });

/** 0812…, +62 812…, 62812… all become 62812…, so one buyer is one row. */
function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "").replace(/^0/, "62");
}

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ dari?: string }> }) {
  const { dari = "all" } = await searchParams;
  const user = await requirePermission("editCustomer");
  // Kasir only sees buyers of the sales the team records, not website customers (same as the Pesanan page).
  const manualOnly = user.role === "kasir";
  const [exportOrders, localOrders, manualOrders] = await Promise.all([
    manualOnly ? [] : prisma.order.findMany({ select: { customerName: true, whatsapp: true, subtotal: true, status: true, createdAt: true } }),
    manualOnly ? [] : fetchLocalOrders(),
    prisma.marketplaceOrder.findMany({
      where: { customerPhone: { not: null } },
      select: { channel: true, customerName: true, customerPhone: true, total: true, status: true, createdAt: true },
    }),
  ]);

  const rows = [
    ...exportOrders.map((o) => ({ channel: "hunayshallots", name: o.customerName, phone: o.whatsapp, total: o.subtotal, status: o.status, date: o.createdAt })),
    ...(localOrders ?? []).map((o) => ({
      channel: "bawanghunay",
      name: o.customer?.name ?? "",
      phone: o.customer?.phone ?? "",
      total: o.total ?? 0,
      status: o.status,
      date: new Date(o.createdAt),
    })),
    ...manualOrders.map((o) => ({ channel: o.channel, name: o.customerName ?? "", phone: o.customerPhone ?? "", total: o.total, status: o.status, date: o.createdAt })),
  ];

  const byPhone = new Map<string, Customer>();
  for (const r of rows) {
    const key = normalizePhone(r.phone);
    if (key.length < 8 || CANCELLED.includes(r.status)) continue;
    const c = byPhone.get(key) ?? { phone: r.phone, waDigits: key, name: "", groups: new Set<Group>(), orders: 0, total: 0, last: new Date(0) };
    c.groups.add(GROUP_OF[r.channel] ?? "online");
    c.orders += 1;
    c.total += r.total;
    if (r.date >= c.last) {
      c.last = r.date;
      c.phone = r.phone;
      if (r.name) c.name = r.name;
    } else if (!c.name && r.name) c.name = r.name;
    byPhone.set(key, c);
  }

  const all = [...byPhone.values()].sort((a, b) => b.last.getTime() - a.last.getTime());
  const shown = dari === "all" ? all : all.filter((c) => c.groups.has(dari as Group));
  const count = (g: Group) => all.filter((c) => c.groups.has(g)).length;

  const tab = (value: string, label: string, n: number) => (
    <Link
      key={value}
      href={value === "all" ? "/admin/customers" : `/admin/customers?dari=${value}`}
      className={`px-3 py-1.5 rounded-full text-sm ${dari === value ? "bg-green-700 text-white" : "bg-white border border-gray-200 text-gray-700"}`}
    >
      {label} ({n})
    </Link>
  );

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Pelanggan</h1>
      <p className="text-sm text-gray-500 mb-4">
        Diambil otomatis dari {manualOnly ? "penjualan POS, TikTok Shop dan Shopee" : "semua pesanan"} yang punya no. HP (pesanan
        batal tidak dihitung). No. HP bisa diisi atau diubah di menu Pesanan.
        {localOrders === null && " Pesanan bawanghunay.com sedang tidak bisa dimuat."}
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        {tab("all", "Semua", all.length)}
        {GROUPS.map((g) => tab(g.value, g.label, count(g.value)))}
      </div>

      {shown.length === 0 ? (
        <p className="text-gray-500">Belum ada pelanggan.</p>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Nama</th>
                <th className="px-4 py-2 font-medium">No. HP</th>
                <th className="px-4 py-2 font-medium">Dari</th>
                <th className="px-4 py-2 font-medium text-right">Order</th>
                <th className="px-4 py-2 font-medium text-right">Total Belanja</th>
                <th className="px-4 py-2 font-medium">Terakhir</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.waDigits} className="border-t border-gray-100">
                  <td className="px-4 py-2">{c.name || <span className="text-gray-400">-</span>}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <a href={`https://wa.me/${c.waDigits}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">
                      {c.phone}
                    </a>
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-1">
                      {GROUPS.filter((g) => c.groups.has(g.value)).map((g) => (
                        <span key={g.value} className={`text-xs font-semibold px-2 py-0.5 rounded-full ${g.className}`}>{g.label}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-right">{c.orders}×</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">{rupiah(c.total)}</td>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">{date(c.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
