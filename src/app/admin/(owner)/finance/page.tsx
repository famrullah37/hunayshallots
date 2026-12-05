import Link from "next/link";
import { getCashEntriesBetween } from "@/actions/cash";
import { getSalesBetween } from "@/actions/sales";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { ADMIN_ONLY, CAPITAL, DRAWINGS } from "@/lib/cash";
import { formatIDR as rupiah } from "@/lib/currency";
import { formatWibDate as fmt, resolvePeriod } from "@/lib/period";
import { CHANNEL_LABELS } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Laporan Keuangan | Hunay Admin" };

const sumBy = <T,>(list: T[], key: (x: T) => string, value: (x: T) => number) => {
  const map = new Map<string, number>();
  for (const x of list) map.set(key(x), (map.get(key(x)) ?? 0) + value(x));
  return [...map.entries()].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
};
const total = (rows: [string, number][]) => rows.reduce((s, [, v]) => s + v, 0);

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  const { period = "month", from, to } = await searchParams;
  const range = resolvePeriod(period, from, to);
  const [{ sales, localOk }, entries] = await Promise.all([
    getSalesBetween(range.start, range.end),
    getCashEntriesBetween(range.start, range.end),
  ]);

  const revenue = sumBy(sales, (s) => CHANNEL_LABELS[s.channel as StockChannel] ?? s.channel, (s) => s.value);
  const otherIncome = sumBy(
    entries.filter((e) => e.type === "in" && !ADMIN_ONLY.has(e.category)),
    (e) => e.category,
    (e) => e.amount,
  );
  const expenses = sumBy(
    entries.filter((e) => e.type === "out" && !ADMIN_ONLY.has(e.category)),
    (e) => e.category,
    (e) => e.amount,
  );
  const equity = (category: string, type: string) =>
    entries.filter((e) => e.category === category && e.type === type).reduce((s, e) => s + e.amount, 0);

  const totalRevenue = total(revenue);
  const totalIncome = totalRevenue + total(otherIncome);
  const totalExpenses = total(expenses);
  const profit = totalIncome - totalExpenses;
  const margin = totalIncome > 0 ? Math.round((profit / totalIncome) * 1000) / 10 : null;
  const unpaid = sales.filter((s) => !s.paid).reduce((s, x) => s + x.value, 0);
  const qs = periodQuery(period, range.from, range.to);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Laporan Keuangan</h1>
        <div className="flex gap-4 text-sm">
          <Link href={`/admin/reports?${qs}`} className="text-green-700 hover:underline">
            Laporan Penjualan →
          </Link>
          <Link href={`/admin/cash?${qs}`} className="text-green-700 hover:underline">
            Laporan Kas →
          </Link>
        </div>
      </div>
      <p className="text-sm text-gray-500 mb-4">
        Laba rugi {fmt(range.from)} – {fmt(range.to)}. Pendapatan = penjualan menurut tanggal pesanan (sama dengan Laporan
        Penjualan, termasuk yang belum lunas). Beban = kas keluar yang dicatat di Kas menurut tanggalnya, jadi bahan baku
        dihitung saat dibeli, bukan saat produknya terjual. Modal dan prive tidak dihitung sebagai pendapatan atau beban.
      </p>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi penjualannya belum ikut dihitung.
        </div>
      )}

      <PeriodPicker path="/admin/finance" period={period} from={range.from} to={range.to} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Stat label="Pendapatan" value={rupiah(totalIncome)} className="text-green-700" />
        <Stat label="Beban" value={rupiah(totalExpenses)} className="text-red-600" />
        <Stat
          label={profit < 0 ? "Rugi bersih" : "Laba bersih"}
          value={rupiah(profit)}
          className={profit < 0 ? "text-red-600" : "text-green-700"}
        />
        <Stat label="Margin laba" value={margin === null ? "—" : `${margin.toLocaleString("id-ID")}%`} />
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-8">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            <Section title="Pendapatan penjualan" />
            {revenue.length === 0 && <Line label="Belum ada penjualan" value={0} muted />}
            {revenue.map(([label, v]) => (
              <Line key={label} label={label} value={v} />
            ))}
            <Section title="Pendapatan lain" />
            {otherIncome.length === 0 && <Line label="—" value={0} muted />}
            {otherIncome.map(([label, v]) => (
              <Line key={label} label={label} value={v} />
            ))}
            <Line label="Total pendapatan" value={totalIncome} strong />
            <Section title="Beban" />
            {expenses.length === 0 && <Line label="Belum ada pengeluaran yang dicatat" value={0} muted />}
            {expenses.map(([label, v]) => (
              <Line key={label} label={label} value={-v} />
            ))}
            <Line label="Total beban" value={-totalExpenses} strong />
            <tr className="bg-gray-50">
              <td className="px-4 py-3 font-bold text-gray-900">{profit < 0 ? "Rugi bersih" : "Laba bersih"}</td>
              <td className={`px-4 py-3 text-right font-bold ${profit < 0 ? "text-red-600" : "text-green-700"}`}>
                {rupiah(profit)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Catatan</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Stat label="Penjualan belum lunas (piutang)" value={rupiah(unpaid)} className={unpaid > 0 ? "text-red-600" : ""} />
        <Stat label={`Modal masuk (${CAPITAL})`} value={rupiah(equity(CAPITAL, "in"))} />
        <Stat label={`Prive (${DRAWINGS})`} value={rupiah(equity(DRAWINGS, "out"))} />
      </div>
    </div>
  );
}

function Section({ title }: { title: string }) {
  return (
    <tr className="bg-gray-50">
      <td colSpan={2} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
        {title}
      </td>
    </tr>
  );
}

function Line({ label, value, strong, muted }: { label: string; value: number; strong?: boolean; muted?: boolean }) {
  return (
    <tr>
      <td className={`px-4 py-2 ${strong ? "font-semibold text-gray-900" : muted ? "text-gray-400" : "pl-8 text-gray-700"}`}>
        {label}
      </td>
      <td className={`px-4 py-2 text-right ${strong ? "font-semibold" : ""} ${value < 0 ? "text-red-600" : "text-gray-900"}`}>
        {muted ? "" : value < 0 ? `(${rupiah(-value)})` : rupiah(value)}
      </td>
    </tr>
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
