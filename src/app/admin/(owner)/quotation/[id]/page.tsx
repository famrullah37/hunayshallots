import { requireAdmin } from "@/actions/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { acceptQuotation, deleteQuotation, getQuotation, setQuotationStatus, type QuotationItem } from "@/actions/quotations";
import DeleteButton from "@/components/admin/DeleteButton";
import PrintButton from "@/components/admin/PrintButton";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";
import { QUOTATION_STATUS } from "@/lib/quotation";
import { waDigits } from "@/lib/shipping";
import SignatureBlock from "@/components/admin/SignatureBlock";
import { getSignature } from "@/lib/signature";
import { terbilang } from "@/lib/terbilang";
import { getDocPhone } from "@/lib/doc-contact";
import DocLetterhead from "@/components/admin/DocLetterhead";
import { getCompanyProfile } from "@/lib/company-profile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quotation | Hunay Admin" };

/** The quotation as a printable A4 document (Cetak / simpan PDF), with its actions above it. */
export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const q = await getQuotation(id);
  if (!q) notFound();
  const signature = await getSignature();
  const docPhone = await getDocPhone();
  const company = await getCompanyProfile();
  const items = q.items as QuotationItem[];
  const withCode = items.some((i) => i.code);
  const subtotal = items.reduce((t, i) => t + i.price * i.quantity, 0);
  const st = QUOTATION_STATUS[q.status] ?? QUOTATION_STATUS.draft;
  const date = formatWibDate(toWibDate(q.createdAt));
  const valid = formatWibDate(toWibDate(q.validUntil));
  const phone = waDigits(q.phone);
  const wa = [
    `Halo ${q.customerName}, berikut penawaran harga Hunay ${q.number}:`,
    ...items.map((i) => `- ${i.name}: ${i.quantity} pcs x ${formatIDR(i.price)} = ${formatIDR(i.price * i.quantity)}`),
    q.shippingCost ? `Ongkir: ${formatIDR(q.shippingCost)}` : "",
    q.discount ? `Diskon: -${formatIDR(q.discount)}` : "",
    `Total: ${formatIDR(q.total)}`,
    `Berlaku sampai ${valid}.`,
    q.paymentTerms ? `Pembayaran: ${q.paymentTerms}.` : "",
    "Terima kasih.",
  ]
    .filter(Boolean)
    .join("\n");
  const editable = q.status !== "diterima";

  return (
    <div>
      <div className="print:hidden mb-6">
        <Link href="/admin/quotation" className="text-sm text-green-700 hover:underline">
          ← Quotation
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{q.number}</h1>
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${st.className}`}>{st.label}</span>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PrintButton />
          {phone && (
            <a
              href={`https://wa.me/${phone}?text=${encodeURIComponent(wa)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-lg border border-green-700 text-sm font-semibold text-green-700 hover:bg-green-50"
            >
              Kirim ringkasan via WhatsApp
            </a>
          )}
          {editable && (
            <Link href={`/admin/quotation/${q.number}/edit`} className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50">
              Ubah
            </Link>
          )}
          {q.status === "draft" && (
            <form action={setQuotationStatus.bind(null, q.id, "terkirim")}>
              <button type="submit" className="px-4 py-2 rounded-lg border border-blue-600 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                Tandai terkirim
              </button>
            </form>
          )}
          {editable && (
            <DeleteButton
              action={acceptQuotation.bind(null, q.id)}
              confirmMessage={`Pembeli setuju? ${q.number} akan menjadi pesanan Reseller / B2B dengan status Baru.`}
              className="px-4 py-2 rounded-lg bg-green-700 text-sm font-semibold text-white hover:bg-green-800"
            >
              Diterima → jadikan pesanan
            </DeleteButton>
          )}
          {editable && q.status !== "ditolak" && (
            <form action={setQuotationStatus.bind(null, q.id, "ditolak")}>
              <button type="submit" className="px-4 py-2 text-sm text-gray-500 hover:text-red-600 hover:underline">
                Ditolak
              </button>
            </form>
          )}
          {editable && (
            <DeleteButton action={deleteQuotation.bind(null, q.id)} confirmMessage={`Hapus ${q.number}?`} className="px-2 py-2 text-sm text-red-600 hover:underline">
              Hapus
            </DeleteButton>
          )}
          {q.orderId && (
            <>
              <Link href="/admin/orders?source=reseller" className="text-sm text-green-700 hover:underline">
                Lihat pesanannya →
              </Link>
              <Link
                href={`/admin/invoice/new?kanal=reseller&ref=${q.orderId}`}
                className="px-4 py-2 rounded-lg bg-green-700 text-sm font-semibold text-white hover:bg-green-800"
              >
                Buat invoice
              </Link>
            </>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500">
          Cetak → pilih &quot;Simpan sebagai PDF&quot; untuk mengirim file PDF ke pembeli.
        </p>
      </div>

      <article className="bg-white text-black mx-auto max-w-[210mm] border border-gray-200 p-10 print:border-0 print:p-0" style={{ fontFamily: "Arial, sans-serif" }}>
        <header className="flex items-start justify-between border-b-2 border-black pb-4">
          <DocLetterhead company={company} phone={docPhone} />
          <div className="text-right">
            <p className="text-xl font-bold">PENAWARAN HARGA</p>
            <p className="text-sm font-mono">{q.number}</p>
            <p className="text-xs text-gray-700">Tanggal: {date}</p>
            <p className="text-xs text-gray-700">Berlaku sampai: {valid}</p>
          </div>
        </header>

        <section className="py-4 text-sm">
          <p className="text-xs font-bold uppercase text-gray-600">Kepada</p>
          <p className="font-semibold">{q.customerName}</p>
          {q.company && <p>{q.company}</p>}
          {q.phone && <p>{q.phone}</p>}
          {q.address && <p className="whitespace-pre-line">{q.address}</p>}
        </section>

        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-y border-black text-left">
              <th className="py-2 pr-2 w-8">No</th>
              {withCode && <th className="py-2 pr-2 w-24">Kode</th>}
              <th className="py-2 pr-2">Produk</th>
              <th className="py-2 pr-2 text-right w-20">Jumlah</th>
              <th className="py-2 pr-2 text-right w-32">Harga / pcs</th>
              <th className="py-2 text-right w-32">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={n} className="border-b border-gray-300">
                <td className="py-2 pr-2">{n + 1}</td>
                {withCode && <td className="py-2 pr-2 font-mono text-xs">{i.code ?? "-"}</td>}
                <td className="py-2 pr-2">{i.name}</td>
                <td className="py-2 pr-2 text-right">{i.quantity} pcs</td>
                <td className="py-2 pr-2 text-right">{formatIDR(i.price)}</td>
                <td className="py-2 text-right">{formatIDR(i.price * i.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-3 ml-auto w-64 text-sm space-y-1">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatIDR(subtotal)}</span>
          </p>
          {q.shippingCost > 0 && (
            <p className="flex justify-between">
              <span>Ongkir</span>
              <span>{formatIDR(q.shippingCost)}</span>
            </p>
          )}
          {q.discount > 0 && (
            <p className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatIDR(q.discount)}</span>
            </p>
          )}
          <p className="flex justify-between border-t border-black pt-1 text-base font-bold">
            <span>Total</span>
            <span>{formatIDR(q.total)}</span>
          </p>
        </div>
        <p className="mt-2 text-right text-sm">
          <span className="font-semibold">Terbilang:</span> <em>{terbilang(q.total)}</em>
        </p>

        <section className="mt-6 text-sm space-y-1">
          <p className="text-xs font-bold uppercase text-gray-600">Syarat</p>
          {q.paymentTerms && <p>Pembayaran: {q.paymentTerms}</p>}
          <p>Penawaran berlaku sampai {valid}. Harga dalam Rupiah.</p>
          {q.notes && <p className="whitespace-pre-line">{q.notes}</p>}
        </section>

        <footer className="mt-12 flex justify-end text-sm">
          <SignatureBlock signature={signature} stampAuto={company.stampAuto} />
        </footer>
      </article>
    </div>
  );
}
