import { getPayableTotals } from "@/actions/payables";
import { getLatePayoutCount } from "@/actions/payouts";
import { getPaymentRequestCounts } from "@/actions/payment-requests";
import { getOpenStockRequestCount } from "@/actions/stock-requests";
import { requirePermission } from "@/actions/auth";
import Link from "next/link";
import { getSalesBetween } from "@/actions/sales";
import { getProductCosts } from "@/actions/costs";
import { getCashRows } from "@/actions/cash";
import { getReceivables } from "@/actions/receivables";
import { getOrderDemand } from "@/actions/demand";
import { prisma } from "@/lib/prisma";
import { formatIDR } from "@/lib/currency";
import { addDays, formatWibDate, startOf, toWibDate } from "@/lib/period";
import { costOfSales, salesByProduct } from "@/lib/sales";
import { LOW_STOCK } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard | Hunay Admin" };

const DAYS = 14;

/**
 * Owner dashboard: today and this month in money, what needs doing now, and sales of the last
 * 14 days. Every number links to the page it comes from.
 */
export default async function AdminDashboard() {
  // Checked here too, not only in the (owner) layout: a page must not rely on its layout for auth.
  const user = await requirePermission("viewDashboard");
  const today = toWibDate(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const end = startOf(addDays(today, 1));
  const chartStart = startOf(addDays(today, -(DAYS - 1)));
  const from = startOf(monthStart) < chartStart ? startOf(monthStart) : chartStart;

  const [{ sales, products, localOk }, costs, { rows: cashRows }, receivables, demand, poCounts, lowProducts, materials, newOrders, quotes, rfqs, payables, requests, stockRequests, latePayouts] =
    await Promise.all([
      getSalesBetween(from, end),
      getProductCosts(),
      getCashRows(end),
      getReceivables(),
      getOrderDemand(),
      prisma.productionOrder.groupBy({ by: ["status"], where: { status: { in: ["baru", "dikerjakan"] } }, _count: true }),
      prisma.product.count({ where: { OR: [{ isActive: true }, { showInPos: true }], stock: { lte: LOW_STOCK } } }),
      prisma.material.findMany({ where: { isActive: true }, select: { stock: true, minStock: true } }),
      Promise.all([
        prisma.order.count({ where: { status: "new" } }),
        prisma.marketplaceOrder.count({ where: { status: "baru", channel: { not: "pos" } } }),
      ]),
      prisma.quotation.count({ where: { status: "terkirim" } }),
      prisma.inquiry.count({ where: { status: "new" } }),
      getPayableTotals(3),
      getPaymentRequestCounts(),
      // Only the admin handles stock requests (the director and finance do not see them here).
      user.role === "admin" ? getOpenStockRequestCount() : Promise.resolve(0),
      getLatePayoutCount(),
    ]);
  // Transfers only move money between accounts: the total over all accounts is the cash rows alone.

  const monthSales = sales.filter((s) => s.date >= startOf(monthStart));
  const todaySales = sales.filter((s) => s.date >= startOf(today));
  const value = (list: typeof sales) => list.reduce((t, s) => t + s.value + s.extra, 0);
  const monthValue = value(monthSales);
  const monthFees = monthSales.reduce((t, s) => t + s.fee, 0);
  const hpp = costOfSales(monthSales, costs);
  const grossProfit = monthValue - monthFees - hpp.total;
  const cash = cashRows.reduce((t, r) => t + (r.type === "in" ? r.amount : -r.amount), 0);
  const receivableTotal = receivables.reduce((t, c) => t + c.total, 0);
  const receivableOld = receivables.reduce((t, c) => t + c.orders.filter((o) => o.age > 30).reduce((s, o) => s + o.amount, 0), 0);
  const poNew = poCounts.find((p) => p.status === "baru")?._count ?? 0;
  const poWork = poCounts.find((p) => p.status === "dikerjakan")?._count ?? 0;
  const lowMaterials = materials.filter((m) => m.stock <= 0 || (m.minStock > 0 && m.stock <= m.minStock)).length;
  const shortages = demand.filter((d) => d.shortage > 0);
  const ordersNew = newOrders[0] + newOrders[1];

  // Sales per day, last 14 days (by order date, like the sales report).
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - (DAYS - 1)));
  const perDay = days.map((d) => ({ day: d, value: value(sales.filter((s) => toWibDate(s.date) === d)) }));
  const maxDay = Math.max(...perDay.map((d) => d.value), 1);
  const topProducts = salesByProduct(monthSales, new Map(products.map((p) => [p.id, p.nameId]))).slice(0, 5);

  const actions = [
    { show: ordersNew > 0, href: "/admin/orders?only=new", text: `${ordersNew} pesanan baru belum diproses` },
    { show: shortages.length > 0, href: "/admin/production#kebutuhan", text: `${shortages.length} produk kurang stok untuk pesanan (perlu dibuat / dibeli)` },
    { show: poNew > 0, href: "/admin/production#po-berjalan", text: `${poNew} PO baru belum dikerjakan${poWork ? `, ${poWork} sedang dikerjakan` : ""}` },
    { show: lowProducts + lowMaterials > 0, href: "/admin/stock", text: `${lowProducts} produk dan ${lowMaterials} bahan / kemasan stoknya menipis atau habis` },
    { show: receivableOld > 0, href: "/admin/piutang", text: `Piutang lebih dari 30 hari: ${formatIDR(receivableOld)}` },
    { show: stockRequests > 0, href: "/admin/stock/permintaan", text: `${stockRequests} permintaan stok dari tim menunggu dijadikan PO` },
    { show: requests.waiting > 0, href: "/admin/pengajuan", text: `${requests.waiting} pengajuan pembayaran menunggu persetujuan Direktur` },
    { show: requests.approved > 0, href: "/admin/pengajuan", text: `${requests.approved} pengajuan disetujui, belum ditransfer / diserahkan` },
    { show: requests.recentDone > 0, href: "/admin/pengajuan", text: `${requests.recentDone} pengajuan baru selesai / ditolak (2 hari terakhir)` },
    { show: latePayouts.count > 0, href: "/admin/pencairan", text: `${latePayouts.count} pesanan TikTok / Shopee belum cair lewat 7 hari: ${formatIDR(latePayouts.amount)}` },
    { show: payables.overdue > 0, href: "/admin/hutang", text: `Hutang vendor lewat jatuh tempo: ${formatIDR(payables.overdue)}` },
    { show: payables.dueSoon > 0, href: "/admin/hutang", text: `Hutang vendor jatuh tempo ≤ 3 hari: ${formatIDR(payables.dueSoon)}` },
    { show: quotes > 0, href: "/admin/quotation", text: `${quotes} quotation terkirim menunggu jawaban pembeli` },
    { show: rfqs > 0, href: "/admin/inquiries", text: `${rfqs} permintaan ekspor (RFQ) baru` },
    { show: hpp.missing.length > 0, href: "/admin/products", text: `${hpp.missing.length} produk terjual belum punya HPP (laba terlihat lebih besar)` },
  ].filter((a) => a.show);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500">{formatWibDate(today)}</p>
      </div>
      {!localOk && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi belum ikut dihitung.
        </p>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <Kpi href="/admin/reports?period=today" label="Penjualan hari ini" value={formatIDR(value(todaySales))} sub={`${todaySales.length} pesanan`} />
        <Kpi href="/admin/reports" label="Penjualan bulan ini" value={formatIDR(monthValue)} sub={`${monthSales.length} pesanan`} />
        <Kpi
          href="/admin/finance"
          label="Laba kotor bulan ini"
          value={formatIDR(grossProfit)}
          sub="penjualan − potongan − HPP"
          tone={grossProfit < 0 ? "bad" : undefined}
        />
        <Kpi href="/admin/cash" label="Saldo kas & bank" value={formatIDR(cash)} sub="semua akun, hari ini" tone={cash < 0 ? "bad" : undefined} />
        <Kpi href="/admin/piutang" label="Piutang" value={formatIDR(receivableTotal)} sub={`${receivables.length} pembeli belum bayar`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] mb-6">
        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900">Penjualan {DAYS} hari terakhir</h2>
          <p className="text-xs text-gray-500 mb-4">Menurut tanggal pesanan, termasuk yang belum lunas. Arahkan kursor ke batang untuk angkanya.</p>
          <div
            className="flex h-40 items-end gap-1 border-b border-gray-200"
            role="img"
            aria-label={`Penjualan per hari, ${DAYS} hari terakhir. Tertinggi ${formatIDR(maxDay)}.`}
          >
            {perDay.map((d) => (
              <div key={d.day} className="group relative flex h-full flex-1 items-end">
                <div
                  className={`w-full rounded-t ${d.day === today ? "bg-green-700" : "bg-green-500"} group-hover:bg-green-800`}
                  style={{ height: `${d.value ? Math.max((d.value / maxDay) * 100, 2) : 0}%` }}
                  title={`${formatWibDate(d.day)}: ${formatIDR(d.value)}`}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-gray-500">
            <span>{formatWibDate(days[0])}</span>
            <span>tertinggi {formatIDR(maxDay === 1 ? 0 : maxDay)}</span>
            <span className="font-semibold text-gray-700">hari ini</span>
          </div>
        </section>

        <section className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900 mb-3">Perlu tindakan</h2>
          {actions.length === 0 ? (
            <p className="text-sm text-green-700">✓ Tidak ada yang mendesak.</p>
          ) : (
            <ul className="space-y-2">
              {actions.map((a) => (
                <li key={a.href + a.text}>
                  <Link href={a.href} className="flex items-start gap-2 text-sm text-gray-800 hover:text-green-700">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
                    <span className="underline-offset-2 hover:underline">{a.text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="font-semibold text-gray-900">Produk terlaris bulan ini</h2>
          <Link href="/admin/reports" className="text-sm text-green-700 hover:underline">
            Laporan penjualan →
          </Link>
        </div>
        {topProducts.length === 0 ? (
          <p className="text-sm text-gray-400">Belum ada penjualan bulan ini.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-gray-500 text-left">
              <tr>
                <th className="py-1.5 font-medium">Produk</th>
                <th className="py-1.5 font-medium text-right">Terjual</th>
                <th className="py-1.5 font-medium text-right">Nilai jual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {topProducts.map((p) => (
                <tr key={p.productId || p.name}>
                  <td className="py-2 text-gray-900">{p.name}</td>
                  <td className="py-2 text-right">{p.quantity} pcs</td>
                  <td className="py-2 text-right font-semibold">{formatIDR(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="flex flex-wrap gap-2 text-sm">
        <span className="text-gray-500">Website:</span>
        <Link href="/admin/products/new" className="text-green-700 hover:underline">
          Tambah produk
        </Link>
        <span className="text-gray-300">·</span>
        <Link href="/admin/blog/new" className="text-green-700 hover:underline">
          Tulis artikel
        </Link>
        <span className="text-gray-300">·</span>
        <Link href="/admin/videos" className="text-green-700 hover:underline">
          Video galeri
        </Link>
      </div>
    </div>
  );
}

function Kpi({ href, label, value, sub, tone }: { href: string; label: string; value: string; sub: string; tone?: "bad" }) {
  return (
    <Link href={href} className="block rounded-xl border border-gray-200 bg-white p-4 transition hover:border-green-600">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone === "bad" ? "text-red-600" : "text-gray-900"}`}>{value}</p>
      <p className="text-xs text-gray-400">{sub}</p>
    </Link>
  );
}
