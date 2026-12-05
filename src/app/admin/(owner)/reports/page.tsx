import Link from "next/link";
import { getSalesBetween } from "@/actions/sales";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { CHANNEL_LABELS, type Sale } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";
import { formatWibDate as fmt, resolvePeriod } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Laporan Penjualan | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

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

  const { sales, products, localOk } = await getSalesBetween(range.start, range.end);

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


  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Laporan Penjualan</h1>
        <div className="flex gap-4 text-sm">
          <Link href={`/admin/cash?${periodQuery(period, range.from, range.to)}`} className="text-green-700 hover:underline">
            Laporan Kas →
          </Link>
          <Link href={`/admin/finance?${periodQuery(period, range.from, range.to)}`} className="text-green-700 hover:underline">
            Laporan Keuangan →
          </Link>
        </div>
      </div>
      <p className="text-sm text-gray-500 mb-4">
        {fmt(range.from)} – {fmt(range.to)}. Dihitung dari pesanan yang sudah diproses, dikirim, atau selesai (menurut
        tanggal pesanan); pesanan Baru dan Batal tidak dihitung. Nilai = harga barang × jumlah, tanpa ongkir. TikTok Shop
        &amp; Shopee: harga jual sebelum potongan platform.
      </p>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi belum ikut dihitung.
        </div>
      )}

      <PeriodPicker path="/admin/reports" period={period} from={range.from} to={range.to} />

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
