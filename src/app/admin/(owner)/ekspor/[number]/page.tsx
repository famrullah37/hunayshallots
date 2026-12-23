import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/actions/auth";
import { cancelExportDeal, getExportDeal, issueCommercial, issueProforma, markExportQuoted } from "@/actions/exports";
import { getUsdRate } from "@/actions/settings";
import { prisma } from "@/lib/prisma";
import { EXPORT_STATUS, usd } from "@/lib/export-docs";
import { getExportSettings } from "@/lib/export-settings";
import { getCompanyProfile } from "@/lib/company-profile";
import { getDocPhone } from "@/lib/doc-contact";
import { getSignature } from "@/lib/signature";
import { formatIDR } from "@/lib/currency";
import { toWibDate } from "@/lib/period";
import ExportDocument, { type ExportDocKind } from "@/components/admin/ExportDocument";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";
import PrintButton from "@/components/admin/PrintButton";

export const dynamic = "force-dynamic";

const input = "border border-gray-300 rounded-lg px-3 py-2 text-sm";
const btn = "px-4 py-2 rounded-lg text-sm font-semibold";

/** One export deal: its documents (tabs), and the next step for its status. */
export default async function ExportDealPage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ doc?: string }> }) {
  await requireAdmin();
  const { number } = await params;
  const { doc } = await searchParams;
  const d = await getExportDeal(number);
  if (!d) notFound();
  const [settings, company, phone, signature, { rate }, order] = await Promise.all([
    getExportSettings(),
    getCompanyProfile(),
    getDocPhone(),
    getSignature(),
    getUsdRate(),
    d.orderId ? prisma.marketplaceOrder.findUnique({ where: { id: d.orderId }, select: { status: true, total: true, externalId: true } }) : Promise.resolve(null),
  ]);
  const paid = d.orderId ? await prisma.orderPayment.findUnique({ where: { channel_orderRef: { channel: "reseller", orderRef: d.orderId } } }) : null;
  const partPaid = d.orderId ? ((await prisma.orderInstallment.aggregate({ where: { orderRef: d.orderId }, _sum: { amount: true } }))._sum.amount ?? 0) : 0;

  const tabs: { kind: ExportDocKind; label: string; on: boolean }[] = [
    { kind: "qe", label: `Quotation ${d.number}`, on: true },
    { kind: "pi", label: `Proforma ${d.piNumber ?? ""}`, on: !!d.piNumber },
    { kind: "ci", label: `Commercial ${d.ciNumber ?? ""}`, on: !!d.ciNumber },
    { kind: "pl", label: "Packing List", on: !!d.ciNumber },
  ];
  const kind: ExportDocKind = tabs.find((t) => t.kind === doc && t.on)?.kind ?? (d.ciNumber ? "ci" : d.piNumber ? "pi" : "qe");
  const st = EXPORT_STATUS[d.status];

  return (
    <div>
      <div className="print:hidden mb-6 max-w-5xl">
        <Link href="/admin/ekspor" className="text-sm text-green-700 hover:underline">
          ← Dokumen Ekspor
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{d.number}</h1>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st?.className ?? ""}`}>{st?.label ?? d.status}</span>
          <span className="text-sm text-gray-500">
            {d.buyerCompany} · {d.buyerCountry} · {usd(d.totalCents)}
          </span>
        </div>

        {/* next step for the status */}
        <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4 space-y-3 text-sm">
          {(d.status === "draft" || d.status === "quoted") && (
            <>
              <div className="flex flex-wrap gap-2">
                <Link href={`/admin/ekspor/${d.number}/edit`} className={`${btn} border border-gray-300 text-gray-700 hover:border-green-700`}>
                  Ubah
                </Link>
                {d.status === "draft" && (
                  <form action={markExportQuoted.bind(null, d.id)}>
                    <button type="submit" className={`${btn} border border-blue-300 text-blue-700 hover:bg-blue-50`}>
                      Tandai sudah dikirim ke pembeli
                    </button>
                  </form>
                )}
              </div>
              <ActionForm action={issueProforma.bind(null, d.id)} className="flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
                <p className="basis-full text-gray-600">
                  <strong>Pembeli setuju?</strong> Terbitkan Proforma Invoice. Program membuat pesanan internal Reseller (Rupiah, kurs di bawah)
                  untuk DP, stok dan kas.
                </p>
                <label>
                  <span className="block text-xs text-gray-500 mb-1">Kurs USD → IDR hari ini</span>
                  <input name="rate" type="number" min={1000} step="any" defaultValue={rate} className={`${input} w-36`} />
                </label>
                <SubmitButton className={`${btn} bg-green-700 text-white hover:bg-green-800 disabled:opacity-60`}>Terbitkan Proforma Invoice</SubmitButton>
              </ActionForm>
            </>
          )}
          {d.status === "accepted" && (
            <>
              <p className="text-gray-700">
                Pesanan internal <strong>{order?.externalId}</strong> ({formatIDR(order?.total ?? 0)}, kurs {d.usdRate?.toLocaleString("id-ID")}):{" "}
                {paid ? "✅ Lunas" : `dibayar ${formatIDR(partPaid)}`} ·{" "}
                <Link href="/admin/orders?source=reseller" className="text-green-700 underline">
                  catat DP / pelunasan (Rupiah yang diterima) di Pesanan → Reseller
                </Link>
                . DP minimal sebelum Diproses, lunas (atau tempo) sebelum dikirim.
              </p>
              <ActionForm action={issueCommercial.bind(null, d.id)} className="flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
                <p className="basis-full text-gray-600">
                  <strong>Barang dikirim?</strong> Terbitkan Commercial Invoice + Packing List (pesanan internal ikut menjadi Dikirim).
                </p>
                <label>
                  <span className="block text-xs text-gray-500 mb-1">Vessel / flight</span>
                  <input name="vessel" maxLength={120} className={`${input} w-48`} />
                </label>
                <label>
                  <span className="block text-xs text-gray-500 mb-1">Container / B/L / AWB</span>
                  <input name="containerNo" maxLength={120} className={`${input} w-48`} />
                </label>
                <label>
                  <span className="block text-xs text-gray-500 mb-1">ETD</span>
                  <input name="etd" type="date" defaultValue={toWibDate(new Date())} className={input} />
                </label>
                <SubmitButton className={`${btn} bg-green-700 text-white hover:bg-green-800 disabled:opacity-60`}>Terbitkan Commercial Invoice</SubmitButton>
              </ActionForm>
            </>
          )}
          {d.status === "shipped" && <p className="text-green-700">✅ Dikirim. Commercial Invoice {d.ciNumber} dan Packing List sudah terbit.</p>}
          {d.status === "cancelled" && <p className="text-gray-500">Dibatalkan.</p>}
          {d.status !== "shipped" && d.status !== "cancelled" && (
            <DeleteButton
              action={cancelExportDeal.bind(null, d.id)}
              confirmMessage={`Batalkan ${d.number}?`}
              className="text-xs text-red-600 hover:underline"
            >
              Batalkan penawaran
            </DeleteButton>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {tabs
            .filter((t) => t.on)
            .map((t) => (
              <Link
                key={t.kind}
                href={`/admin/ekspor/${d.number}?doc=${t.kind}`}
                className={`rounded-lg px-3 py-1.5 text-sm ${t.kind === kind ? "bg-green-700 text-white" : "border border-gray-300 text-gray-700 hover:border-green-700"}`}
              >
                {t.label}
              </Link>
            ))}
          <PrintButton />
        </div>
      </div>

      <ExportDocument deal={d} kind={kind} settings={settings} company={company} phone={phone} signature={signature} />
    </div>
  );
}
