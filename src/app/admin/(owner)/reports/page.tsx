import Link from "next/link";
import FinanceTabs from "@/components/admin/FinanceTabs";
import { getSalesBetween } from "@/actions/sales";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { getProductCosts } from "@/actions/costs";
import { CHANNEL_LABELS, type Sale } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";
import { formatWibDate as fmt, resolvePeriod } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Penjualan · Keuangan | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

function totals(sales: Sale[]) {
  const value = (list: Sale[]) => list.reduce((s, x) => s + x.value, 0);
  return {
    count: sales.length,
    value: value(sales),
    fee: sales.reduce((s, x) => s + x.fee, 0),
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

  const [{ sales, products, localOk }, costs] = await Promise.all([
    getSalesBetween(range.start, range.end),
    getProductCosts(),
  ]);

  const total = totals(sales);
  const channels = (Object.keys(CHANNEL_LABELS) as StockChannel[]).map((channel) => ({
    channel,
    ...totals(sales.filter((s) => s.channel === channel)),
  }));

  const nameById = new Map(products.map((p) => [p.id, p.nameId]));
  // Marketplace fees are per order: spread each order's fee over its items by value, so the
  // per-product profit of TikTok/Shopee sales is not overstated.
  const byProduct = new Map<string, { productId: string; name: string; quantity: number; value: number; fee: number }>();
  for (const s of sales) {
    for (const i of s.items) {
      const key = i.productId || `name:${i.name}`;
      const row = byProduct.get(key) ?? { productId: i.productId, name: nameById.get(i.productId) ?? i.name, quantity: 0, value: 0, fee: 0 };
      row.quantity += i.quantity;
      row.value += i.price * i.quantity;
      if (s.fee > 0 && s.value > 0) row.fee += (s.fee * i.price * i.quantity) / s.value;
      byProduct.set(key, row);
    }
  }
  const productRows = [...byProduct.entries()].sort((a, b) => b[1].value - a[1].value);


  return (
    <div>
      <FinanceTabs active="sales" query={periodQuery(period, range.from, range.to)} />
      <p className="text-sm text-gray-500 mb-4">
        {fmt(range.from)} – {fmt(range.to)}. Dihitung dari pesanan yang sudah diproses, dikirim, atau selesai (menurut
        tanggal pesanan); pesanan Baru dan Batal tidak dihitung. Omzet = harga jual × jumlah, tanpa ongkir. Bersih = setelah
        potongan TikTok Shop/Shopee. Laba kotor = nilai jual − potongan − HPP (harga modal dari menu Produk).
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
              <th className="px-4 py-3 font-medium text-right">Potongan</th>
              <th className="px-4 py-3 font-medium text-right">Bersih</th>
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
                <td className="px-4 py-3 text-right text-gray-500">{c.fee > 0 ? `(${rupiah(c.fee)})` : "-"}</td>
                <td className="px-4 py-3 text-right">{rupiah(c.value - c.fee)}</td>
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
                <th className="px-4 py-3 font-medium text-right">Nilai jual</th>
                <th className="px-4 py-3 font-medium text-right">Potongan</th>
                <th className="px-4 py-3 font-medium text-right">HPP</th>
                <th className="px-4 py-3 font-medium text-right">Laba kotor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {productRows.map(([key, p]) => {
                const cost = costs.get(p.productId);
                const hpp = cost === undefined ? null : cost * p.quantity;
                const profit = hpp === null ? null : Math.round(p.value - p.fee - hpp);
                return (
                  <tr key={key}>
                    <td className="px-4 py-3 text-gray-900">{p.name}</td>
                    <td className="px-4 py-3 text-right">{p.quantity}</td>
                    <td className="px-4 py-3 text-right font-semibold">{rupiah(p.value)}</td>
                    <td className="px-4 py-3 text-right text-gray-500">{p.fee > 0 ? `(${rupiah(Math.round(p.fee))})` : "-"}</td>
                    <td className="px-4 py-3 text-right text-gray-500">
                      {hpp === null ? (
                        p.productId ? (
                          <Link href={`/admin/products/${p.productId}/edit`} className="text-xs font-semibold text-amber-700 hover:underline">
                            isi HPP
                          </Link>
                        ) : (
                          "-"
                        )
                      ) : (
                        `(${rupiah(hpp)})`
                      )}
                    </td>
                    <td className={`px-4 py-3 text-right font-semibold ${profit !== null && profit < 0 ? "text-red-600" : "text-green-700"}`}>
                      {profit === null ? "-" : rupiah(profit)}
                      {profit !== null && p.value > 0 && (
                        <span className="block text-xs font-normal text-gray-400">{Math.round((profit / p.value) * 100)}%</span>
                      )}
                    </td>
                  </tr>
                );
              })}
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
