import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { createInvoice } from "@/actions/invoices";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { loadInvoiceSource, recentInvoiceCandidates } from "@/lib/invoice-server";
import { formatIDR } from "@/lib/currency";
import { DEFAULT_PAYMENT_TERMS } from "@/lib/quotation";
import { addDays, formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buat invoice | Hunay Admin" };

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";

/** Step 1: pick an order. Step 2 (?kanal=&ref=): check the buyer's details, dates and shipping. */
export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ kanal?: string; ref?: string }> }) {
  await requirePermission("manageInvoices");
  const { kanal, ref } = await searchParams;
  const today = toWibDate(new Date());

  if (!kanal || !ref) {
    const candidates = await recentInvoiceCandidates();
    // Reseller / B2B first (they need the invoice); POS and the websites only when the buyer
    // asks; TikTok Shop, Shopee and Instagram are left out (billed by the platform / chat).
    const needed = candidates.filter((c) => c.channel === "reseller");
    const onRequest = candidates.filter((c) => ["pos", "hunayshallots", "bawanghunay"].includes(c.channel));
    const row = (c: (typeof candidates)[number]) => (
      <Link
        key={`${c.channel}:${c.orderRef}`}
        href={`/admin/invoice/new?kanal=${encodeURIComponent(c.channel)}&ref=${encodeURIComponent(c.orderRef)}`}
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-green-50"
      >
        <span>
          <strong>{c.customerName}</strong>
          <span className="text-gray-500">
            {" "}
            · {c.channelLabel} {c.orderNumber} · {formatWibDate(toWibDate(c.date))}
          </span>
          <span className="block text-xs text-gray-400">{c.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</span>
        </span>
        <span className="font-semibold whitespace-nowrap">{formatIDR(c.items.reduce((t, i) => t + i.price * i.quantity, 0) + c.shipping)}</span>
      </Link>
    );
    const group = (title: string, list: typeof candidates, empty: string) => (
      <section className="mb-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-2">{title}</h2>
        {list.length === 0 ? (
          <p className="text-sm text-gray-400">{empty}</p>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">{list.map(row)}</div>
        )}
      </section>
    );
    return (
      <div className="max-w-4xl">
        <Link href="/admin/invoice" className="text-sm text-green-700 hover:underline">
          ← Invoice
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-1">Buat invoice</h1>
        <p className="text-sm text-gray-500 mb-5">Pilih pesanannya (60 hari terakhir, belum punya invoice).</p>
        {group("Reseller / B2B (dari Quotation)", needed, "Tidak ada pesanan Reseller yang belum punya invoice.")}
        {group("Kalau diminta pembeli", onRequest, "Tidak ada.")}
        <p className="text-xs text-gray-400">
          TikTok Shop, Shopee dan Instagram tidak ditampilkan: tagihannya dari platform / chat. Pembeli luar negeri: pakai Dokumen
          Ekspor (USD).
        </p>
      </div>
    );
  }

  const src = await loadInvoiceSource(kanal, ref);
  if (!src)
    return (
      <div>
        <p className="text-gray-500">Pesanan tidak ditemukan.</p>
        <Link href="/admin/invoice/new" className="text-green-700 underline">
          Pilih pesanan lain
        </Link>
      </div>
    );
  const subtotal = src.items.reduce((t, i) => t + (i.listPrice ?? i.price) * i.quantity, 0);
  const net = src.items.reduce((t, i) => t + i.price * i.quantity, 0);

  return (
    <div className="max-w-3xl">
      <Link href="/admin/invoice/new" className="text-sm text-green-700 hover:underline">
        ← Pilih pesanan lain
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-1">Buat invoice</h1>
      <p className="text-sm text-gray-500 mb-4">
        {src.channelLabel} {src.orderNumber} · {formatWibDate(toWibDate(src.date))}
      </p>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4 text-sm">
        <table className="w-full">
          <tbody className="divide-y divide-gray-100">
            {src.items.map((i, n) => (
              <tr key={n}>
                <td className="py-1.5">{i.name}</td>
                <td className="py-1.5 text-right text-gray-500">
                  {i.quantity} × {formatIDR(i.listPrice ?? i.price)}
                </td>
                <td className="py-1.5 text-right">{formatIDR((i.listPrice ?? i.price) * i.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {subtotal !== net && <p className="mt-2 text-right text-amber-700">Diskon −{formatIDR(subtotal - net)}</p>}
        <p className="mt-1 text-xs text-gray-400">Barang dan harga diambil dari pesanan (tidak bisa diubah di sini).</p>
      </div>

      <ActionForm action={createInvoice.bind(null, src.channel, src.orderRef)} className="bg-white rounded-xl border border-gray-200 p-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Nama pembeli</span>
          <input name="customerName" required maxLength={120} defaultValue={src.customerName} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Perusahaan / toko (opsional)</span>
          <input name="company" maxLength={120} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">No. HP</span>
          <input name="phone" maxLength={30} defaultValue={src.phone ?? ""} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Ongkir (Rp)</span>
          <input name="shippingCost" inputMode="numeric" defaultValue={src.shipping || ""} placeholder="0" className={input} />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="block text-gray-600 mb-1">Alamat</span>
          <textarea name="address" rows={2} maxLength={500} defaultValue={src.address ?? ""} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Tanggal invoice</span>
          <input name="issueDate" type="date" required defaultValue={today} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Jatuh tempo</span>
          <input name="dueDate" type="date" required defaultValue={addDays(today, 7)} className={input} />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="block text-gray-600 mb-1">Syarat pembayaran</span>
          <input name="paymentTerms" maxLength={300} defaultValue={DEFAULT_PAYMENT_TERMS} className={input} />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="block text-gray-600 mb-1">Catatan (opsional)</span>
          <textarea name="notes" rows={2} maxLength={1000} className={input} />
        </label>
        <div className="sm:col-span-2">
          <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-60">
            Buat invoice
          </SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
