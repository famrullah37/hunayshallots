import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { LAPSED_DAYS, LOYAL_VISITS, getCustomerOrders, normalizePhone, summarizeCustomers, type CustomerGroup as Group, type RepeatKind } from "@/lib/customers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pelanggan | Hunay Admin" };

// Customer list built from orders (see @/lib/customers). Click a name for the details.

const GROUPS: { value: Group; label: string; className: string }[] = [
  { value: "tiktok", label: "🎵 TikTok", className: "bg-gray-900 text-white" },
  { value: "instagram", label: "📸 Instagram", className: "bg-pink-50 text-pink-700" },
  { value: "online", label: "🌐 Online", className: "bg-blue-50 text-blue-700" },
  { value: "offline", label: "🏪 Offline", className: "bg-emerald-50 text-emerald-700" },
];

const KIND: Record<RepeatKind, { label: string; className: string }> = {
  baru: { label: "Baru", className: "bg-gray-100 text-gray-600" },
  ulang: { label: "Ulang", className: "bg-blue-100 text-blue-700" },
  setia: { label: "Setia", className: "bg-amber-100 text-amber-800" },
};

// Repeat filters: ulang = bought on 2+ different days (setia included), lama = repeat buyer gone quiet.
const JENIS = ["all", "ulang", "setia", "baru", "lama"] as const;
type Jenis = (typeof JENIS)[number];
const URUT = { terakhir: "Terakhir beli", order: "Order terbanyak", belanja: "Belanja terbesar" } as const;
type Urut = keyof typeof URUT;

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const date = (d: Date) => d.toLocaleDateString("id-ID", { dateStyle: "medium" });

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ dari?: string; q?: string; jenis?: string; urut?: string }>;
}) {
  const params = await searchParams;
  const { dari = "all", q = "" } = params;
  const jenis: Jenis = JENIS.includes(params.jenis as Jenis) ? (params.jenis as Jenis) : "all";
  const urut: Urut = params.urut && params.urut in URUT ? (params.urut as Urut) : "terakhir";
  const user = await requirePermission("editCustomer");
  // Kasir only sees buyers of the sales the team records, not website customers (same as the Pesanan page).
  const manualOnly = user.role === "kasir";
  const { orders: rows, localOk } = await getCustomerOrders(manualOnly);

  const all = summarizeCustomers(rows);
  const search = q.trim().toLowerCase();
  const searchDigits = normalizePhone(search);
  const inChannel = dari === "all" ? all : all.filter((c) => c.groups.has(dari as Group));
  const matchesJenis = (c: (typeof all)[number], j: Jenis) =>
    j === "all" || (j === "ulang" ? c.kind !== "baru" : j === "lama" ? c.lapsed : c.kind === j);
  const shown = inChannel
    .filter((c) => matchesJenis(c, jenis))
    .filter((c) => !search || c.name.toLowerCase().includes(search) || (searchDigits.length >= 3 && c.waDigits.includes(searchDigits)))
    .sort((a, b) =>
      urut === "order" ? b.visits - a.visits || b.total - a.total : urut === "belanja" ? b.total - a.total : b.last.getTime() - a.last.getTime(),
    );
  const count = (g: Group) => all.filter((c) => c.groups.has(g)).length;
  const countJenis = (j: Jenis) => inChannel.filter((c) => matchesJenis(c, j)).length;
  const repeatRate = inChannel.length ? Math.round((countJenis("ulang") / inChannel.length) * 100) : 0;

  // Links keep the other filters.
  const href = (change: Record<string, string>) => {
    const next: Record<string, string> = { dari, q, jenis, urut, ...change };
    const query = new URLSearchParams(
      Object.entries(next).filter(([k, v]) => v && !(k === "dari" && v === "all") && !(k === "jenis" && v === "all") && !(k === "urut" && v === "terakhir")),
    ).toString();
    return query ? `/admin/customers?${query}` : "/admin/customers";
  };

  const tab = (value: string, label: string, n: number) => (
    <Link
      key={value}
      href={href({ dari: value })}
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
        {!localOk && !manualOnly && " Pesanan bawanghunay.com sedang tidak bisa dimuat."} Klik nama untuk melihat detail.
      </p>

      {inChannel.length > 0 && (
        <div className="mb-4 grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Link href={href({ jenis: "ulang" })} className="rounded-xl border border-blue-200 bg-blue-50 p-3 hover:border-blue-400">
            <p className="text-xs text-blue-700">Beli lagi (≥ 2 hari berbeda)</p>
            <p className="text-lg font-bold text-blue-900">
              {countJenis("ulang")} <span className="text-sm font-normal">dari {inChannel.length} · {repeatRate}%</span>
            </p>
          </Link>
          <Link href={href({ jenis: "setia" })} className="rounded-xl border border-amber-200 bg-amber-50 p-3 hover:border-amber-400">
            <p className="text-xs text-amber-800">Setia (≥ {LOYAL_VISITS}× beli)</p>
            <p className="text-lg font-bold text-amber-900">{countJenis("setia")}</p>
          </Link>
          <Link href={href({ jenis: "baru" })} className="rounded-xl border border-gray-200 bg-white p-3 hover:border-gray-400">
            <p className="text-xs text-gray-500">Baru sekali beli</p>
            <p className="text-lg font-bold text-gray-900">{countJenis("baru")}</p>
          </Link>
          <Link href={href({ jenis: "lama" })} className="rounded-xl border border-red-200 bg-red-50 p-3 hover:border-red-400">
            <p className="text-xs text-red-700">Pelanggan ulang, &gt; {LAPSED_DAYS} hari tidak beli</p>
            <p className="text-lg font-bold text-red-800">{countJenis("lama")}</p>
          </Link>
        </div>
      )}

      <form className="mb-3 flex flex-wrap gap-2">
        {dari !== "all" && <input type="hidden" name="dari" value={dari} />}
        {jenis !== "all" && <input type="hidden" name="jenis" value={jenis} />}
        {urut !== "terakhir" && <input type="hidden" name="urut" value={urut} />}
        <input
          name="q"
          defaultValue={q}
          placeholder="Cari nama atau no. HP"
          className="w-64 border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
        />
        <button className="px-3 py-1.5 rounded-lg bg-green-700 text-white text-sm">Cari</button>
        {q && (
          <Link href={href({ q: "" })} className="px-3 py-1.5 text-sm text-gray-500 underline">
            Hapus
          </Link>
        )}
      </form>

      <div className="flex flex-wrap gap-2 mb-4">
        {tab("all", "Semua", all.length)}
        {GROUPS.map((g) => tab(g.value, g.label, count(g.value)))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4 text-sm">
        <div className="flex flex-wrap gap-1">
          {(
            [
              ["all", "Semua"],
              ["ulang", "Beli lagi"],
              ["setia", "Setia"],
              ["baru", "Baru"],
              ["lama", "Lama tidak beli"],
            ] as [Jenis, string][]
          ).map(([value, label]) => (
            <Link
              key={value}
              href={href({ jenis: value })}
              className={`px-2.5 py-1 rounded-lg ${jenis === value ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-600"}`}
            >
              {label}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 text-gray-500">
          Urut:
          {(Object.keys(URUT) as Urut[]).map((u) => (
            <Link key={u} href={href({ urut: u })} className={`px-2 py-1 rounded ${urut === u ? "font-semibold text-gray-900 underline" : "hover:text-gray-800"}`}>
              {URUT[u]}
            </Link>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="text-gray-500">{search || jenis !== "all" ? "Tidak ada pelanggan yang cocok." : "Belum ada pelanggan."}</p>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Nama</th>
                <th className="px-4 py-2 font-medium">No. HP</th>
                <th className="px-4 py-2 font-medium">Dari</th>
                <th className="px-4 py-2 font-medium text-right">Beli</th>
                <th className="px-4 py-2 font-medium text-right">Total Belanja</th>
                <th className="px-4 py-2 font-medium">Terakhir</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.waDigits} className="border-t border-gray-100">
                  <td className="px-4 py-2">
                    <Link href={`/admin/customers/${c.waDigits}`} className="font-medium text-gray-900 hover:text-green-700 hover:underline">
                      {c.name || <span className="text-gray-400">(tanpa nama)</span>}
                    </Link>
                  </td>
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
                  <td className="px-4 py-2 text-right whitespace-nowrap">
                    <span className={`mr-1.5 text-xs font-semibold px-2 py-0.5 rounded-full ${KIND[c.kind].className}`}>{KIND[c.kind].label}</span>
                    {c.visits}×
                    {c.orders > c.visits && <span className="text-xs text-gray-400"> ({c.orders} order)</span>}
                  </td>
                  <td className="px-4 py-2 text-right whitespace-nowrap">{rupiah(c.total)}</td>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">
                    {date(c.last)}
                    <span className={`block text-xs ${c.lapsed ? "text-red-600 font-semibold" : "text-gray-400"}`}>
                      {c.daysSinceLast === 0 ? "hari ini" : `${c.daysSinceLast} hari lalu`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
