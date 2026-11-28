import Link from "next/link";
import { getOrdersBetween } from "@/actions/order";
import { getMarketplaceOrdersBetween } from "@/actions/marketplace";
import { getProducts } from "@/actions/products";
import { getPayments } from "@/actions/payments";
import { fetchLocalOrders } from "@/lib/bawanghunay";
import { CHANNEL_LABELS, toSales, type Sale } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Laporan Penjualan | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

// Period boundaries in WIB (UTC+7, no DST). Dates are "yyyy-mm-dd".
const toWibDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const startOf = (date: string) => new Date(`${date}T00:00:00+07:00`);
const addDays = (date: string, n: number) => {
  const d = startOf(date);
  d.setUTCDate(d.getUTCDate() + n);
  return toWibDate(d);
};
const isDate = (s?: string): s is string =>
  Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(startOf(s).getTime()));

const PERIODS = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 hari" },
  { value: "month", label: "Bulan ini" },
  { value: "lastmonth", label: "Bulan lalu" },
] as const;

/** Inclusive from/to dates for display, and [start, end) instants for filtering. */
function resolvePeriod(period: string, from?: string, to?: string) {
  const today = toWibDate(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const range = (f: string, t: string) => ({ from: f, to: t, start: startOf(f), end: startOf(addDays(t, 1)) });

  if (period === "custom" && isDate(from) && isDate(to)) return from <= to ? range(from, to) : range(to, from);
  if (period === "today") return range(today, today);
  if (period === "7d") return range(addDays(today, -6), today);
  if (period === "lastmonth") {
    const lastMonthEnd = addDays(monthStart, -1);
    return range(`${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd);
  }
  return range(monthStart, today);
}

function totals(sales: Sale[]) {
  const value = (list: Sale[]) => list.reduce((s, x) => s + x.value, 0);
  return {
    count: sales.length,
    value: value(sales),
    paid: value(sales.filter((x) => x.paid)),
    unpaid: value(sales.filter((x) => !x.paid)),
  };
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  const { period = "month", from, to } = await searchParams;
  const range = resolvePeriod(period, from, to);

  const [exportOrders, localOrders, manualOrders, products, payments] = await Promise.all([
    getOrdersBetween(range.start, range.end).catch(() => []),
    fetchLocalOrders(),
    getMarketplaceOrdersBetween(range.start, range.end).catch(() => []),
    getProducts().catch(() => []),
    getPayments().catch(() => new Map()),
  ]);
  const sales = toSales(
    { exportOrders, localOrders: localOrders ?? [], manualOrders },
    products,
    new Set(payments.keys()),
  ).filter((s) => s.sold && s.date >= range.start && s.date < range.end);

  const total = totals(sales);
  const channels = (Object.keys(CHANNEL_LABELS) as StockChannel[]).map((channel) => ({
    channel,
    ...totals(sales.filter((s) => s.channel === channel)),
  }));

  const nameById = new Map(products.map((p) => [p.id, p.nameId]));
  const byProduct = new Map<string, { name: string; quantity: number; value: number }>();
  for (const s of sales) {
    for (const i of s.items) {
      const key = i.productId || `name:${i.name}`;
      const row = byProduct.get(key) ?? { name: nameById.get(i.productId) ?? i.name, quantity: 0, value: 0 };
      row.quantity += i.quantity;
      row.value += i.price * i.quantity;
      byProduct.set(key, row);
    }
  }
  const productRows = [...byProduct.entries()].sort((a, b) => b[1].value - a[1].value);

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-sm font-semibold transition ${active ? "bg-green-700 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-green-700"}`;
  const fmt = (d: string) => startOf(d).toLocaleDateString("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Laporan Penjualan</h1>
      <p className="text-sm text-gray-500 mb-4">
        {fmt(range.from)} – {fmt(range.to)}. Dihitung dari pesanan yang sudah diproses, dikirim, atau selesai (menurut
        tanggal pesanan); pesanan Baru dan Batal tidak dihitung. Nilai = harga barang × jumlah, tanpa ongkir. TikTok Shop
        &amp; Shopee: harga jual sebelum potongan platform.
      </p>

      {localOrders === null && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi belum ikut dihitung.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-6">
        {PERIODS.map((p) => (
          <Link key={p.value} href={`/admin/reports?period=${p.value}`} className={chip(period === p.value)}>
            {p.label}
          </Link>
        ))}
        <form action="/admin/reports" className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="period" value="custom" />
          <input
            type="date"
            name="from"
            defaultValue={range.from}
            required
            className="border border-gray-300 rounded-lg px-2 py-1"
            aria-label="Dari tanggal"
          />
          <span className="text-gray-400">–</span>
          <input
            type="date"
            name="to"
            defaultValue={range.to}
            required
            className="border border-gray-300 rounded-lg px-2 py-1"
            aria-label="Sampai tanggal"
          />
          <button type="submit" className={chip(period === "custom")}>
            Terapkan
          </button>
        </form>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Stat label="Omzet" value={rupiah(total.value)} />
        <Stat label="Sudah lunas" value={rupiah(total.paid)} className="text-green-700" />
        <Stat label="Belum lunas" value={rupiah(total.unpaid)} className={total.unpaid > 0 ? "text-red-600" : ""} />
        <Stat label="Jumlah pesanan" value={String(total.count)} />
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Per kanal</h2>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-8">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Kanal</th>
              <th className="px-4 py-3 font-medium text-right">Pesanan</th>
              <th className="px-4 py-3 font-medium text-right">Omzet</th>
              <th className="px-4 py-3 font-medium text-right">Lunas</th>
              <th className="px-4 py-3 font-medium text-right">Belum lunas</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {channels.map((c) => (
              <tr key={c.channel}>
                <td className="px-4 py-3 text-gray-900">{CHANNEL_LABELS[c.channel]}</td>
                <td className="px-4 py-3 text-right">{c.count}</td>
                <td className="px-4 py-3 text-right font-semibold">{rupiah(c.value)}</td>
                <td className="px-4 py-3 text-right text-green-700">{rupiah(c.paid)}</td>
                <td className="px-4 py-3 text-right">
                  {c.unpaid > 0 ? (
                    <Link href="/admin/orders?only=unpaid" className="text-red-600 hover:underline">
                      {rupiah(c.unpaid)}
                    </Link>
                  ) : (
                    rupiah(0)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Per produk</h2>
      {productRows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">
          Belum ada penjualan pada periode ini.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Produk</th>
                <th className="px-4 py-3 font-medium text-right">Terjual</th>
                <th className="px-4 py-3 font-medium text-right">Nilai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {productRows.map(([key, p]) => (
                <tr key={key}>
                  <td className="px-4 py-3 text-gray-900">{p.name}</td>
                  <td className="px-4 py-3 text-right">{p.quantity}</td>
                  <td className="px-4 py-3 text-right font-semibold">{rupiah(p.value)}</td>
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
