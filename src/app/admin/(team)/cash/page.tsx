import FinanceTabs from "@/components/admin/FinanceTabs";
import { flowGroup, type CashType, type FlowGroup } from "@/lib/cash";
import { getCurrentUser } from "@/actions/auth";
import { deleteCashEntry, getCashRows, getMyCashEntries } from "@/actions/cash";
import CashEntryForm from "@/components/admin/CashEntryForm";
import DeleteButton from "@/components/admin/DeleteButton";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { formatIDR as rupiah } from "@/lib/currency";
import { formatWibDate as fmt, resolvePeriod, toWibDate } from "@/lib/period";
import { unitLabel } from "@/lib/materials";
import { prisma } from "@/lib/prisma";

/** Raw materials and packaging a purchase can be added to. */
const stockOptions = () =>
  prisma.material.findMany({
    where: { isActive: true, kind: { in: ["bahan_baku", "kemasan"] } },
    select: { id: true, name: true, kind: true, unit: true },
    orderBy: { name: "asc" },
  });

export const dynamic = "force-dynamic";
export const metadata = { title: "Kas · Keuangan | Hunay Admin" };

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  // The (team) layout already signed the user in; employees only record entries.
  const user = await getCurrentUser();
  if (user?.role !== "admin") return <StaffCash />;

  const { period = "month", from, to } = await searchParams;
  const range = resolvePeriod(period, from, to);
  const [{ rows: all, localOk }, materials] = await Promise.all([getCashRows(range.end), stockOptions()]);

  const signed = (r: { type: string; amount: number }) => (r.type === "in" ? r.amount : -r.amount);
  const opening = all.filter((r) => r.date < range.start).reduce((s, r) => s + signed(r), 0);
  const rows = all.filter((r) => r.date >= range.start);
  const cashIn = rows.filter((r) => r.type === "in").reduce((s, r) => s + r.amount, 0);
  const cashOut = rows.filter((r) => r.type === "out").reduce((s, r) => s + r.amount, 0);
  const closing = opening + cashIn - cashOut;

  const byCategory = (type: "in" | "out") => {
    const map = new Map<string, number>();
    for (const r of rows) if (r.type === type) map.set(r.category, (map.get(r.category) ?? 0) + r.amount);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const ledger = rows.reduce<((typeof rows)[number] & { balance: number })[]>(
    (acc, r) => [...acc, { ...r, balance: (acc.at(-1)?.balance ?? opening) + signed(r) }],
    [],
  );

  const qs = periodQuery(period, range.from, range.to);

  return (
    <div>
      <FinanceTabs active="cash" query={qs} />
      <p className="text-sm text-gray-500 mb-4">
        {fmt(range.from)} – {fmt(range.to)}. Kas masuk dari pesanan dihitung otomatis saat pesanan ditandai Lunas
        (menurut tanggal ditandai); pesanan Batal tidak dihitung. Pesanan bawanghunay.com dihitung sebesar total transfer
        pembeli (termasuk ongkir), jadi ongkir yang dibayar ke kurir dicatat sebagai pengeluaran &quot;Ongkir&quot;. Kanal lain
        dihitung dari harga barang × jumlah. Pengeluaran dan pemasukan lain dicatat di bawah.
      </p>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi pembayarannya belum ikut dihitung.
        </div>
      )}

      <PeriodPicker path="/admin/cash" period={period} from={range.from} to={range.to} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Stat label="Saldo awal" value={rupiah(opening)} />
        <Stat label="Kas masuk" value={rupiah(cashIn)} className="text-green-700" />
        <Stat label="Kas keluar" value={rupiah(cashOut)} className="text-red-600" />
        <Stat label="Saldo akhir" value={rupiah(closing)} className={closing < 0 ? "text-red-600" : ""} />
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Catat uang masuk / keluar</h2>
      <CashEntryForm isAdmin today={toWibDate(new Date())} materials={materials} />

      <h2 className="text-lg font-semibold text-gray-900 mb-1">Arus Kas</h2>
      <p className="text-sm text-gray-500 mb-3">
        Dari mana uang datang dan ke mana perginya, dikelompokkan menjadi operasi (jualan dan biaya sehari-hari), investasi
        (beli peralatan/mesin), dan pendanaan (modal, pinjaman, prive).
      </p>
      <CashFlow rows={rows} opening={opening} closing={closing} />

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        <CategoryTable title="Kas masuk per kategori" rows={byCategory("in")} className="text-green-700" />
        <CategoryTable title="Kas keluar per kategori" rows={byCategory("out")} className="text-red-600" />
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Buku kas</h2>
      {ledger.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">
          Belum ada transaksi pada periode ini.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                <th className="px-4 py-3 font-medium text-right">Masuk</th>
                <th className="px-4 py-3 font-medium text-right">Keluar</th>
                <th className="px-4 py-3 font-medium text-right">Saldo</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <tr className="bg-gray-50/50">
                <td className="px-4 py-3 text-gray-500" colSpan={5}>
                  Saldo awal
                </td>
                <td className="px-4 py-3 text-right font-semibold">{rupiah(opening)}</td>
                <td />
              </tr>
              {ledger.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{fmt(toWibDate(r.date))}</td>
                  <td className="px-4 py-3 text-gray-900">{r.category}</td>
                  <td className="px-4 py-3 text-gray-600">{r.description}</td>
                  <td className="px-4 py-3 text-right text-green-700">{r.type === "in" ? rupiah(r.amount) : ""}</td>
                  <td className="px-4 py-3 text-right text-red-600">{r.type === "out" ? rupiah(r.amount) : ""}</td>
                  <td className={`px-4 py-3 text-right font-semibold ${r.balance < 0 ? "text-red-600" : ""}`}>{rupiah(r.balance)}</td>
                  <td className="px-4 py-3 text-right">
                    {r.entryId && (
                      <DeleteButton
                        action={deleteCashEntry.bind(null, r.entryId)}
                        confirmMessage={`Hapus transaksi ${r.category} ${rupiah(r.amount)}?`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Hapus
                      </DeleteButton>
                    )}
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

async function StaffCash() {
  const [entries, materials] = await Promise.all([getMyCashEntries(), stockOptions()]);
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Catat Kas</h1>
      <p className="text-sm text-gray-500 mb-4">
        Catat uang yang keluar (beli bahan baku, kemasan, ongkir, dll.) atau masuk di luar pesanan. Pilih &quot;Hitung per
        satuan&quot; untuk mengisi jumlah × harga satuan; pembelian bahan baku / kemasan bisa langsung menambah stok. Penjualan
        dari pesanan tidak perlu dicatat di sini. Salah catat? Hubungi admin untuk menghapusnya.
      </p>
      <CashEntryForm isAdmin={false} today={toWibDate(new Date())} materials={materials} />

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Catatan saya</h2>
      {entries.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada catatan.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                <th className="px-4 py-3 font-medium text-right">Masuk</th>
                <th className="px-4 py-3 font-medium text-right">Keluar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{fmt(toWibDate(e.date))}</td>
                  <td className="px-4 py-3 text-gray-900">{e.category}</td>
                  <td className="px-4 py-3 text-gray-600">{[unitLabel(e), e.note].filter(Boolean).join(" · ")}</td>
                  <td className="px-4 py-3 text-right text-green-700">{e.type === "in" ? rupiah(e.amount) : ""}</td>
                  <td className="px-4 py-3 text-right text-red-600">{e.type === "out" ? rupiah(e.amount) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <p className="text-sm text-gray-500">{label}</p>
      <p className={`text-2xl font-bold text-gray-900 mt-1 ${className}`}>{value}</p>
    </div>
  );
}

function CategoryTable({ title, rows, className }: { title: string; rows: [string, number][]; className: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <h3 className="px-4 py-3 bg-gray-50 text-sm font-medium text-gray-600">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-gray-400">—</p>
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            {rows.map(([category, amount]) => (
              <tr key={category}>
                <td className="px-4 py-2 text-gray-900">{category}</td>
                <td className={`px-4 py-2 text-right font-semibold ${className}`}>{rupiah(amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const FLOW_SECTIONS: { group: FlowGroup; title: string; net: string }[] = [
  { group: "operasi", title: "Kegiatan operasi", net: "Kas bersih dari operasi" },
  { group: "investasi", title: "Kegiatan investasi", net: "Kas bersih dari investasi" },
  { group: "pendanaan", title: "Kegiatan pendanaan", net: "Kas bersih dari pendanaan" },
];

/** Cash flow statement for the period: per group, cash in and out by category, then the net. */
function CashFlow({
  rows,
  opening,
  closing,
}: {
  rows: { type: "in" | "out"; category: string; amount: number }[];
  opening: number;
  closing: number;
}) {
  const lines = (group: FlowGroup) => {
    const map = new Map<string, number>();
    for (const r of rows) {
      if (flowGroup(r.type as CashType, r.category) !== group) continue;
      const key = `${r.type === "in" ? "Masuk" : "Keluar"}: ${r.category}`;
      map.set(key, (map.get(key) ?? 0) + (r.type === "in" ? r.amount : -r.amount));
    }
    // Cash in first, then the biggest amounts
    return [...map.entries()].sort((a, b) => (b[1] > 0 ? 1 : 0) - (a[1] > 0 ? 1 : 0) || Math.abs(b[1]) - Math.abs(a[1]));
  };
  const nets = FLOW_SECTIONS.map((s) => lines(s.group).reduce((sum, [, v]) => sum + v, 0));
  const change = nets.reduce((a, b) => a + b, 0);
  const money = (v: number) => (v < 0 ? `(${rupiah(-v)})` : rupiah(v));

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-8">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-gray-100">
          <tr>
            <td className="px-4 py-2 font-semibold text-gray-900">Saldo kas awal periode</td>
            <td className="px-4 py-2 text-right font-semibold">{money(opening)}</td>
          </tr>
          {FLOW_SECTIONS.map((s, i) => {
            const ls = lines(s.group);
            return [
              <tr key={`${s.group}-h`} className="bg-gray-50">
                <td colSpan={2} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {s.title}
                </td>
              </tr>,
              ...(ls.length === 0
                ? [
                    <tr key={`${s.group}-empty`}>
                      <td className="px-4 py-2 pl-8 text-gray-400">—</td>
                      <td />
                    </tr>,
                  ]
                : ls.map(([label, v]) => (
                    <tr key={`${s.group}-${label}`}>
                      <td className="px-4 py-2 pl-8 text-gray-700">{label}</td>
                      <td className={`px-4 py-2 text-right ${v < 0 ? "text-red-600" : "text-green-700"}`}>{money(v)}</td>
                    </tr>
                  ))),
              <tr key={`${s.group}-net`}>
                <td className="px-4 py-2 font-semibold text-gray-900">{s.net}</td>
                <td className={`px-4 py-2 text-right font-semibold ${nets[i] < 0 ? "text-red-600" : ""}`}>{money(nets[i])}</td>
              </tr>,
            ];
          })}
          <tr className="bg-gray-50">
            <td className="px-4 py-2 font-semibold text-gray-900">{change < 0 ? "Penurunan kas" : "Kenaikan kas"}</td>
            <td className={`px-4 py-2 text-right font-semibold ${change < 0 ? "text-red-600" : "text-green-700"}`}>{money(change)}</td>
          </tr>
          <tr className="bg-gray-50">
            <td className="px-4 py-3 font-bold text-gray-900">Saldo kas akhir periode</td>
            <td className={`px-4 py-3 text-right font-bold ${closing < 0 ? "text-red-600" : ""}`}>{money(closing)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
