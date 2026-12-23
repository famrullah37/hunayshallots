import { requirePermission } from "@/actions/auth";
import Link from "next/link";
import { isPayoutChannel } from "@/lib/payout";
import FinanceTabs from "@/components/admin/FinanceTabs";
import PaidToggle from "@/components/admin/PaidToggle";
import { can } from "@/lib/roles";
import { getReceivables } from "@/actions/receivables";
import { setPaid } from "@/actions/payments";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";
import { waDigits } from "@/lib/shipping";

export const dynamic = "force-dynamic";
export const metadata = { title: "Piutang · Keuangan | Hunay Admin" };

const BUCKETS = [
  { label: "0–7 hari", min: 0, max: 7, className: "text-gray-900" },
  { label: "8–30 hari", min: 8, max: 30, className: "text-amber-700" },
  { label: "> 30 hari", min: 31, max: Infinity, className: "text-red-600" },
];

/** Who still owes money, per buyer, oldest first; collect by WhatsApp or mark orders paid. */
export default async function ReceivablesPage() {
  const user = await requirePermission("viewFinance");
  const canMarkPaid = can(user.role, "markPaid");
  // Buyers' phone and address only for admin / cashier / finance (not rendered for others).
  const canSeeContact = can(user.role, "viewBuyerContact");
  const customers = await getReceivables();
  const total = customers.reduce((t, c) => t + c.total, 0);
  const orders = customers.reduce((t, c) => t + c.orders.length, 0);
  const bucketTotal = (min: number, max: number) =>
    customers.reduce((t, c) => t + c.orders.filter((o) => o.age >= min && o.age <= max).reduce((s, o) => s + o.amount, 0), 0);

  return (
    <div>
      <FinanceTabs active="receivable" query="" />
      <p className="text-sm text-gray-500 mb-4">
        Pesanan yang sudah diproses tapi belum ditandai Lunas, dikelompokkan per pembeli dan diurutkan dari yang paling lama.
        Ditandai lunas di sini = sama dengan di menu Pesanan.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="rounded-xl border border-green-700 bg-green-50 p-4">
          <p className="text-xs text-gray-500">Total piutang</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{formatIDR(total)}</p>
          <p className="text-xs text-gray-500">
            {customers.length} pembeli · {orders} pesanan
          </p>
        </div>
        {BUCKETS.map((b) => (
          <div key={b.label} className="rounded-xl border border-gray-200 bg-white p-4">
            <p className="text-xs text-gray-500">Umur {b.label}</p>
            <p className={`text-xl font-bold mt-1 ${b.className}`}>{formatIDR(bucketTotal(b.min, b.max))}</p>
          </div>
        ))}
      </div>

      {customers.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Tidak ada piutang. Semua pesanan yang diproses sudah lunas.</div>
      ) : (
        <div className="space-y-3">
          {customers.map((c) => {
            const phone = canSeeContact ? waDigits(c.phone) : "";
            const lines = c.orders.map((o) => `- ${o.number} (${formatWibDate(toWibDate(o.date))}): ${formatIDR(o.amount)}`).join("\n");
            const wa = `Halo ${c.name}, kami dari Hunay ingin mengingatkan pembayaran pesanan berikut:\n${lines}\nTotal: ${formatIDR(c.total)}\nTerima kasih.`;
            const ageClass = c.age > 30 ? "bg-red-100 text-red-700" : c.age > 7 ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-600";
            return (
              <details key={c.key} className="bg-white rounded-xl border border-gray-200">
                <summary className="cursor-pointer list-none p-4 flex flex-wrap items-center justify-between gap-3">
                  <span>
                    <span className="font-semibold text-gray-900">{c.name}</span>
                    <span className={`ml-2 px-2 py-0.5 rounded-full text-xs font-semibold ${ageClass}`}>{c.age} hari</span>
                    <span className="block text-xs text-gray-500">
                      {[canSeeContact ? c.phone : null, `${c.orders.length} pesanan`, `tertua ${formatWibDate(toWibDate(c.oldest))}`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-lg font-bold text-gray-900">{formatIDR(c.total)}</span>
                    {phone && (
                      <a
                        href={`https://wa.me/${phone}?text=${encodeURIComponent(wa)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-green-700 text-xs font-semibold text-green-700 hover:bg-green-50"
                      >
                        Tagih via WA
                      </a>
                    )}
                  </span>
                </summary>
                <div className="border-t border-gray-100 px-4 py-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-gray-500 text-left">
                      <tr>
                        <th className="py-1.5 font-medium">Pesanan</th>
                        <th className="py-1.5 font-medium">Kanal</th>
                        <th className="py-1.5 font-medium">Tanggal</th>
                        <th className="py-1.5 font-medium text-right">Umur</th>
                        <th className="py-1.5 font-medium text-right">Jumlah</th>
                        <th className="py-1.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {c.orders.map((o) => (
                        <tr key={`${o.channel}:${o.orderRef}`}>
                          <td className="py-2 font-mono text-xs">{o.number}</td>
                          <td className="py-2 text-gray-600">{o.channelLabel}</td>
                          <td className="py-2 text-gray-600 whitespace-nowrap">{formatWibDate(toWibDate(o.date))}</td>
                          <td className="py-2 text-right text-gray-600">{o.age} hari</td>
                          <td className="py-2 text-right font-semibold whitespace-nowrap">{formatIDR(o.amount)}</td>
                          <td className="py-2 pl-3 text-right">
                            {canMarkPaid &&
                              (isPayoutChannel(o.channel) ? (
                                <Link href="/admin/pencairan" className="text-xs font-semibold text-amber-800 hover:underline">
                                  ⏳ Catat di Pencairan
                                </Link>
                              ) : (
                                <PaidToggle paid={false} onChange={setPaid.bind(null, o.channel, o.orderRef)} />
                              ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {canSeeContact && c.address && <p className="mt-2 text-xs text-gray-500">Alamat: {c.address}</p>}
                </div>
              </details>
            );
          })}
        </div>
      )}

      <p className="mt-6 text-xs text-gray-500">
        Pesanan Baru (belum diproses) belum dihitung sebagai piutang. Lihat semua pesanan belum lunas di{" "}
        <Link href="/admin/orders?only=unpaid" className="text-green-700 underline">
          Pesanan → Belum lunas
        </Link>
        .
      </p>
    </div>
  );
}
