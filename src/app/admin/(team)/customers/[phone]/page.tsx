import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/actions/auth";
import { CANCELLED, GROUP_OF, LAPSED_DAYS, getCustomerOrders, normalizePhone, summarizeCustomers } from "@/lib/customers";
import { CHANNEL_LABELS } from "@/lib/sales";
import { statusText } from "@/lib/order-ref";
import type { StockChannel } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Detail Pelanggan | Hunay Admin" };

const GROUP_LABEL = { tiktok: "🎵 TikTok", instagram: "📸 Instagram", online: "🌐 Online", offline: "🏪 Offline" } as const;
const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const date = (d: Date) => d.toLocaleDateString("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const channelLabel = (c: string) => CHANNEL_LABELS[c as StockChannel] ?? c;

/** One customer: contact, totals, favourite products and every order (all channels). */
export default async function CustomerDetailPage({ params }: { params: Promise<{ phone: string }> }) {
  const { phone } = await params;
  const user = await requirePermission("editCustomer");
  const key = normalizePhone(decodeURIComponent(phone));
  if (key.length < 8) notFound();

  const { orders: all, localOk } = await getCustomerOrders(user.role === "kasir");
  const orders = all.filter((o) => normalizePhone(o.phone) === key).sort((a, b) => b.date.getTime() - a.date.getTime());
  if (orders.length === 0) notFound();

  const counted = orders.filter((o) => !CANCELLED.includes(o.status));
  const summary = summarizeCustomers(orders)[0];
  const KIND = {
    baru: { label: "Baru (sekali beli)", className: "bg-gray-100 text-gray-600" },
    ulang: { label: `Pelanggan ulang · ${summary?.visits ?? 0}× beli`, className: "bg-blue-100 text-blue-700" },
    setia: { label: `Pelanggan setia · ${summary?.visits ?? 0}× beli`, className: "bg-amber-100 text-amber-800" },
  };
  const latest = orders[0];
  const name = orders.find((o) => o.name)?.name ?? "";
  const address = orders.find((o) => o.address)?.address ?? "";
  const total = counted.reduce((t, o) => t + o.total, 0);
  const unpaid = counted.filter((o) => o.paid === false);
  const unpaidTotal = unpaid.reduce((t, o) => t + o.total, 0);
  const first = counted.length ? counted[counted.length - 1].date : null;
  const last = counted.length ? counted[0].date : null;
  const groups = [...new Set(orders.map((o) => GROUP_OF[o.channel] ?? "online"))];
  const names = [...new Set(orders.map((o) => o.name.trim()).filter(Boolean))];

  // Favourite products: quantity bought over all orders that were not cancelled.
  const products = new Map<string, { quantity: number; value: number }>();
  for (const o of counted) {
    for (const i of o.items) {
      const p = products.get(i.name) ?? { quantity: 0, value: 0 };
      p.quantity += i.quantity;
      p.value += i.price * i.quantity;
      products.set(i.name, p);
    }
  }
  const favourites = [...products.entries()].sort((a, b) => b[1].quantity - a[1].quantity).slice(0, 5);

  // Days between orders, to see how often they come back.
  const gaps = counted
    .slice(0, -1)
    .map((o, i) => (o.date.getTime() - counted[i + 1].date.getTime()) / 86_400_000)
    .filter((d) => d >= 1);
  const everyDays = gaps.length ? Math.round(gaps.reduce((t, d) => t + d, 0) / gaps.length) : null;

  const kpi = (label: string, value: string, note?: string, warn = false) => (
    <div className={`rounded-xl border p-4 ${warn ? "border-red-200 bg-red-50" : "border-gray-200 bg-white"}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-lg font-bold ${warn ? "text-red-700" : "text-gray-900"}`}>{value}</p>
      {note && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}
    </div>
  );

  return (
    <div>
      <Link href="/admin/customers" className="text-sm text-green-700 hover:underline">
        ← Pelanggan
      </Link>

      <div className="mt-2 mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{name || "(tanpa nama)"}</h1>
          {summary && (
            <div className="mt-1 flex flex-wrap gap-2">
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${KIND[summary.kind].className}`}>{KIND[summary.kind].label}</span>
              {summary.lapsed && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                  {summary.daysSinceLast} hari tidak beli (&gt; {LAPSED_DAYS} hari) — sapa lewat WhatsApp
                </span>
              )}
            </div>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <a href={`https://wa.me/${key}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">
              {latest.phone}
            </a>
            {groups.map((g) => (
              <span key={g} className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                {GROUP_LABEL[g]}
              </span>
            ))}
          </div>
          {address && <p className="mt-1 text-sm text-gray-600 max-w-2xl">📍 {address}</p>}
          {names.length > 1 && <p className="mt-1 text-xs text-gray-500">Nama lain di pesanan: {names.filter((n) => n !== name).join(", ")}</p>}
        </div>
        <a
          href={`https://wa.me/${key}`}
          target="_blank"
          rel="noopener noreferrer"
          className="px-4 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-700"
        >
          Chat WhatsApp
        </a>
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-5 mb-6">
        {kpi("Jumlah order", `${counted.length}×`, orders.length > counted.length ? `+${orders.length - counted.length} batal` : undefined)}
        {kpi("Total belanja", rupiah(total))}
        {kpi("Rata-rata per order", counted.length ? rupiah(Math.round(total / counted.length)) : "-")}
        {kpi("Order pertama / terakhir", last ? date(last) : "-", first && counted.length > 1 ? `pertama ${date(first)}` : undefined)}
        {unpaid.length
          ? kpi("Belum lunas", rupiah(unpaidTotal), `${unpaid.length} pesanan`, true)
          : kpi("Kembali belanja", everyDays ? `± tiap ${everyDays} hari` : "-", counted.length < 2 ? "baru 1 order" : undefined)}
      </div>

      {favourites.length > 0 && (
        <section className="mb-6">
          <h2 className="text-sm font-semibold text-gray-700 mb-2">Produk yang sering dibeli</h2>
          <div className="flex flex-wrap gap-2">
            {favourites.map(([product, p]) => (
              <span key={product} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm">
                {product} <strong className="text-gray-900">{p.quantity} pcs</strong>
                <span className="text-gray-400"> · {rupiah(p.value)}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      <h2 className="text-sm font-semibold text-gray-700 mb-2">Riwayat pesanan ({orders.length})</h2>
      {!localOk && user.role !== "kasir" && <p className="text-xs text-amber-700 mb-2">Pesanan bawanghunay.com sedang tidak bisa dimuat.</p>}
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500 text-left">
            <tr>
              <th className="px-4 py-2 font-medium">Tanggal</th>
              <th className="px-4 py-2 font-medium">Kanal / No.</th>
              <th className="px-4 py-2 font-medium">Produk</th>
              <th className="px-4 py-2 font-medium text-right">Total</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Bayar</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => {
              const cancelled = CANCELLED.includes(o.status);
              return (
                <tr key={`${o.channel}:${o.orderRef}`} className={`border-t border-gray-100 align-top ${cancelled ? "text-gray-400" : ""}`}>
                  <td className="px-4 py-2 whitespace-nowrap">{date(o.date)}</td>
                  <td className="px-4 py-2">
                    <div>{channelLabel(o.channel)}</div>
                    <div className="text-xs text-gray-500">{o.number}</div>
                  </td>
                  <td className="px-4 py-2">
                    <ul className="space-y-0.5">
                      {o.items.map((i, n) => (
                        <li key={n}>
                          {i.quantity}× {i.name} <span className="text-gray-400">@ {rupiah(i.price)}</span>
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className={`px-4 py-2 text-right whitespace-nowrap ${cancelled ? "line-through" : ""}`}>{rupiah(o.total)}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{statusText(o.status)}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    {o.paid === true && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">Lunas</span>}
                    {o.paid === false && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Belum lunas</span>}
                    {o.paid === null && <span className="text-gray-400">-</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">
        Pesanan batal tampil abu-abu dan tidak dihitung. Bayar &quot;-&quot; = penjualan langsung (lunas di kasir) atau pesanan belum
        diproses.
      </p>
    </div>
  );
}
