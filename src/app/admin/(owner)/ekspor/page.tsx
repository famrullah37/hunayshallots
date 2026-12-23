import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { getExportDeals } from "@/actions/exports";
import { EXPORT_STATUS, usd } from "@/lib/export-docs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dokumen Ekspor | Hunay Admin" };

/** Export deals: quotation (QE) -> proforma invoice (PI) -> commercial invoice + packing list (CI). */
export default async function ExportDealsPage() {
  await requireAdmin();
  const deals = await getExportDeals();
  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Dokumen Ekspor (USD)</h1>
        <Link href="/admin/ekspor/new" className="px-4 py-2 rounded-lg bg-green-700 text-white text-sm font-semibold hover:bg-green-800">
          + Penawaran ekspor
        </Link>
      </div>
      <p className="text-sm text-gray-500 mb-5">
        Untuk pembeli luar negeri, bahasa Inggris: Quotation (QE) → Proforma Invoice (PI, DP) → Commercial Invoice + Packing List (CI,
        saat kirim). PI membuat pesanan internal Reseller dalam Rupiah, jadi DP, stok, kas dan aturan kirim sama dengan Reseller.
        Data rekening USD / SWIFT di Pengaturan → Ekspor.
      </p>
      {deals.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada penawaran ekspor.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
          {deals.map((d) => (
            <Link key={d.id} href={`/admin/ekspor/${d.number}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-green-50">
              <span>
                <span className="font-mono text-xs text-gray-500">{[d.number, d.piNumber, d.ciNumber].filter(Boolean).join(" · ")}</span>
                <span className="block font-semibold text-gray-900">
                  {d.buyerCompany} <span className="font-normal text-gray-500">— {d.buyerCountry} · {d.incoterm}</span>
                </span>
              </span>
              <span className="flex items-center gap-3">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${EXPORT_STATUS[d.status]?.className ?? ""}`}>{EXPORT_STATUS[d.status]?.label ?? d.status}</span>
                <span className="font-semibold tabular-nums">{usd(d.totalCents)}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
