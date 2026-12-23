import { requireAdmin } from "@/actions/auth";
import Link from "next/link";
import { getQuotations } from "@/actions/quotations";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";
import { QUOTATION_STATUS } from "@/lib/quotation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quotation | Hunay Admin" };

export default async function QuotationListPage() {
  await requireAdmin();
  const list = await getQuotations();
  const today = toWibDate(new Date());

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Quotation (penawaran harga)</h1>
        <Link href="/admin/quotation/new" className="px-4 py-2 bg-green-700 text-white rounded-lg font-semibold hover:bg-green-800">
          + Buat quotation
        </Link>
      </div>
      <p className="text-sm text-gray-500 mb-6">
        Penawaran harga untuk pembeli lokal (reseller, toko, katering), dalam Rupiah. Quotation yang diterima bisa langsung dijadikan
        pesanan Reseller / B2B.
      </p>

      {list.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada quotation.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">No.</th>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Pembeli</th>
                <th className="px-4 py-3 font-medium text-right">Total</th>
                <th className="px-4 py-3 font-medium">Berlaku sampai</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((q) => {
                const st = QUOTATION_STATUS[q.status] ?? QUOTATION_STATUS.draft;
                const expired = q.status !== "diterima" && q.status !== "ditolak" && toWibDate(q.validUntil) < today;
                return (
                  <tr key={q.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-mono text-xs">
                      <Link href={`/admin/quotation/${q.number}`} className="text-green-700 hover:underline">
                        {q.number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{formatWibDate(toWibDate(q.createdAt))}</td>
                    <td className="px-4 py-3 text-gray-900">
                      {q.customerName}
                      {q.company && <span className="block text-xs text-gray-400">{q.company}</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{formatIDR(q.total)}</td>
                    <td className={`px-4 py-3 whitespace-nowrap ${expired ? "text-red-600" : "text-gray-600"}`}>
                      {formatWibDate(toWibDate(q.validUntil))}
                      {expired && " (lewat)"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${st.className}`}>{st.label}</span>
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
