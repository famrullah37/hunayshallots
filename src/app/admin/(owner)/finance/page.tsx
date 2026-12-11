import { requirePermission } from "@/actions/auth";
import FinanceTabs from "@/components/admin/FinanceTabs";
import { getCashEntriesBetween } from "@/actions/cash";
import { getSalesBetween } from "@/actions/sales";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { CAPITAL, DRAWINGS, flowGroup, type CashType } from "@/lib/cash";
import { formatIDR as rupiah } from "@/lib/currency";
import { formatWibDate as fmt, resolvePeriod } from "@/lib/period";
import Link from "next/link";
import { getProductCosts } from "@/actions/costs";
import { getOpnameValueBetween } from "@/actions/opname";
import { CHANNEL_LABELS, COST_OF_GOODS_CATEGORIES, costOfSales } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Laba Rugi · Keuangan | Hunay Admin" };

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
  await requirePermission("viewFinance");
  const { period = "month", from, to } = await searchParams;
  const range = resolvePeriod(period, from, to);
  const [{ sales, localOk }, entries, costs, opnameValue] = await Promise.all([
    getSalesBetween(range.start, range.end),
    getCashEntriesBetween(range.start, range.end),
    getProductCosts(),
    getOpnameValueBetween(range.start, range.end),
  ]);

  const revenue = sumBy(sales, (s) => CHANNEL_LABELS[s.channel as StockChannel] ?? s.channel, (s) => s.value);
  // Only operating entries are income or expense; capital, loans, drawings and equipment
  // purchases move cash but are not profit or loss (they show in the cash flow statement).
  const operating = (e: { type: string; category: string }) => flowGroup(e.type as CashType, e.category) === "operasi";
  const otherIncome = sumBy(
    entries.filter((e) => e.type === "in" && operating(e)),
    (e) => e.category,
    (e) => e.amount,
  );
  // Raw materials and packaging are covered by HPP (counted when the product is sold), so
  // buying them is not an expense here, or they would be counted twice.
  const isStockPurchase = (e: { type: string; category: string }) =>
    e.type === "out" && COST_OF_GOODS_CATEGORIES.includes(e.category);
  const expenses = sumBy(
    entries.filter((e) => e.type === "out" && operating(e) && !isStockPurchase(e)),
    (e) => e.category,
    (e) => e.amount,
  );
  const stockPurchases = entries.filter(isStockPurchase).reduce((s, e) => s + e.amount, 0);
  const fees = sumBy(
    sales.filter((s) => s.fee > 0),
    (s) => CHANNEL_LABELS[s.channel as StockChannel] ?? s.channel,
    (s) => s.fee,
  );
  const hpp = costOfSales(sales, costs);
  // bawanghunay.com buyers pay shipping (+ unique code) on top of the items; the courier is
  // paid from Kas as "Ongkir", so the income side must be here too or profit comes out too low.
  const shippingPaid = sales.reduce((s, x) => s + x.extra, 0);
  const equity = (category: string, type: string) =>
    entries.filter((e) => e.category === category && e.type === type).reduce((s, e) => s + e.amount, 0);

  const totalRevenue = total(revenue) + shippingPaid;
  const totalFees = total(fees);
  const grossProfit = totalRevenue - totalFees - hpp.total;
  // Stock take differences: goods lost / damaged (negative) are a cost, found goods a gain.
  const totalExpenses = total(expenses) - opnameValue;
  const totalIncome = totalRevenue + total(otherIncome);
  const profit = grossProfit + total(otherIncome) - totalExpenses;
  // Net margin on what the business keeps from sales (after marketplace fees) plus other income.
  const netIncome = totalIncome - totalFees;
  const margin = netIncome > 0 ? Math.round((profit / netIncome) * 1000) / 10 : null;
  const unpaid = sales.filter((s) => !s.paid).reduce((s, x) => s + x.value, 0);
  const qs = periodQuery(period, range.from, range.to);

  return (
    <div>
      <FinanceTabs active="profit" query={qs} />
      <p className="text-sm text-gray-500 mb-2">
        {fmt(range.from)} – {fmt(range.to)}
      </p>
      <details className="mb-4 text-sm text-gray-500">
        <summary className="cursor-pointer text-green-700">Bagaimana laba dihitung?</summary>
        <p className="mt-2">
        Penjualan = harga jual menurut tanggal pesanan (termasuk yang belum
        lunas), dikurangi potongan TikTok Shop/Shopee dan HPP (harga modal × jumlah terjual, dari menu Produk). Beban = kas
        keluar di Kas selain bahan baku &amp; kemasan, karena keduanya sudah dihitung lewat HPP. Modal, pinjaman, prive, dan
        pembelian peralatan tidak dihitung (lihat tab Kas &amp; Arus Kas). Ongkir yang dibayar pembeli bawanghunay.com
        ikut dihitung sebagai penjualan, karena ongkir ke kurir dicatat sebagai beban.
        </p>
      </details>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi penjualannya belum ikut dihitung.
        </div>
      )}

      {hpp.missing.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <p className="font-semibold">HPP belum diisi untuk produk berikut, jadi modalnya dihitung Rp 0 dan laba terlihat lebih besar:</p>
          <ul className="mt-1 list-disc pl-5">
            {hpp.missing.map((m) => (
              <li key={m.productId || m.name}>
                {m.productId ? (
                  <Link href={`/admin/products/${m.productId}/edit`} className="underline">
                    {m.name}
                  </Link>
                ) : (
                  m.name
                )}{" "}
                ({m.quantity} terjual)
              </li>
            ))}
          </ul>
        </div>
      )}

      <PeriodPicker path="/admin/finance" period={period} from={range.from} to={range.to} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Stat label="Penjualan" value={rupiah(totalRevenue)} className="text-green-700" />
        <Stat label="Laba kotor" value={rupiah(grossProfit)} className={grossProfit < 0 ? "text-red-600" : "text-green-700"} />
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
            <Section title="Penjualan (harga jual)" />
            {revenue.length === 0 && <Line label="Belum ada penjualan" value={0} muted />}
            {revenue.map(([label, v]) => (
              <Line key={label} label={label} value={v} />
            ))}
            {shippingPaid > 0 && <Line label="Ongkir & kode unik dibayar pembeli" value={shippingPaid} />}
            <Line label="Total penjualan" value={totalRevenue} strong />
            <Section title="Potongan marketplace" />
            {fees.length === 0 && <Line label="—" value={0} muted />}
            {fees.map(([label, v]) => (
              <Line key={label} label={label} value={-v} />
            ))}
            <Section title="HPP (harga modal barang terjual)" />
            <Line label="HPP" value={-hpp.total} />
            <Line label="Laba kotor" value={grossProfit} strong />
            <Section title="Pendapatan lain" />
            {otherIncome.length === 0 && <Line label="—" value={0} muted />}
            {otherIncome.map(([label, v]) => (
              <Line key={label} label={label} value={v} />
            ))}
            <Section title="Beban operasional" />
            {expenses.length === 0 && opnameValue === 0 && <Line label="Belum ada pengeluaran yang dicatat" value={0} muted />}
            {expenses.map(([label, v]) => (
              <Line key={label} label={label} value={-v} />
            ))}
            {opnameValue !== 0 && <Line label="Selisih stok opname" value={opnameValue} />}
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Penjualan belum lunas (piutang)" value={rupiah(unpaid)} className={unpaid > 0 ? "text-red-600" : ""} />
        <Stat label="Belanja bahan baku & kemasan (masuk HPP, bukan beban)" value={rupiah(stockPurchases)} />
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
