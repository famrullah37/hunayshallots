import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/actions/auth";
import { cancelInvoice, getInvoice } from "@/actions/invoices";
import DeleteButton from "@/components/admin/DeleteButton";
import PrintButton from "@/components/admin/PrintButton";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { CONTACT_EMAIL } from "@/lib/contact";
import { formatIDR } from "@/lib/currency";
import { decryptField } from "@/lib/field-crypto";
import type { InvoiceItem } from "@/lib/invoice-server";
import { formatWibDate, toWibDate } from "@/lib/period";
import { CHANNEL_LABELS } from "@/lib/sales";
import { SENDER, waDigits } from "@/lib/shipping";
import type { StockChannel } from "@/lib/stock";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice | Hunay Admin" };

/** The invoice as a printable A4 document (Cetak / simpan PDF), with its actions above it. */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("viewFinance");
  const { id } = await params;
  const inv = await getInvoice(id);
  if (!inv) notFound();
  const items = inv.items as InvoiceItem[];
  const cancelled = inv.status === "batal";
  const today = toWibDate(new Date());
  const overdue = !inv.paid && !cancelled && toWibDate(inv.dueDate) < today;
  const issue = formatWibDate(toWibDate(inv.issueDate));
  const due = formatWibDate(toWibDate(inv.dueDate));
  // Where the buyer transfers to: active bank / e-wallet accounts (numbers stored encrypted).
  const banks = (await prisma.account.findMany({ where: { isActive: true, type: { not: "tunai" } }, orderBy: { sortOrder: "asc" } }))
    .map((a) => ({ name: a.bankName || a.name, number: decryptField(a.accountNumber), holder: decryptField(a.holderName) }))
    .filter((a) => a.number);
  const phone = waDigits(inv.phone ?? "");
  const wa = [
    `Halo ${inv.customerName}, berikut invoice Hunay ${inv.number}:`,
    ...items.map((i) => `- ${i.name}: ${i.quantity} x ${formatIDR(i.listPrice ?? i.price)}`),
    inv.discount ? `Diskon: -${formatIDR(inv.discount)}` : "",
    inv.shippingCost ? `Ongkir: ${formatIDR(inv.shippingCost)}` : "",
    `Total: ${formatIDR(inv.total)}`,
    `Jatuh tempo: ${due}.`,
    ...banks.map((b) => `Transfer ke ${b.name} ${b.number}${b.holder ? ` a.n. ${b.holder}` : ""}`),
    "Terima kasih.",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div>
      <div className="print:hidden mb-6">
        <Link href="/admin/invoice" className="text-sm text-green-700 hover:underline">
          ← Invoice
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-gray-900">{inv.number}</h1>
          {cancelled ? (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-500">Batal</span>
          ) : inv.paid ? (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-700">Lunas</span>
          ) : (
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${overdue ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
              {overdue ? "Lewat jatuh tempo" : "Belum lunas"}
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-gray-500">
          Pesanan {CHANNEL_LABELS[inv.channel as StockChannel] ?? inv.channel} {inv.orderNumber} · dibuat {inv.createdBy ?? "-"}. Lunas
          mengikuti tanda Lunas di pesanan (Keuangan → Piutang).
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <PrintButton />
          {phone && !cancelled && (
            <a
              href={`https://wa.me/${phone}?text=${encodeURIComponent(wa)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-lg border border-green-700 text-sm font-semibold text-green-700 hover:bg-green-50"
            >
              Kirim ringkasan via WhatsApp
            </a>
          )}
          {!cancelled && can(user.role, "manageInvoices") && (
            <DeleteButton
              action={cancelInvoice.bind(null, inv.id)}
              confirmMessage={`Batalkan ${inv.number}? Pesanannya bisa dibuatkan invoice baru.`}
              className="px-2 py-2 text-sm text-red-600 hover:underline"
            >
              Batalkan invoice
            </DeleteButton>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500">Cetak → pilih &quot;Simpan sebagai PDF&quot; untuk mengirim file PDF ke pembeli.</p>
      </div>

      <article className="relative bg-white text-black mx-auto max-w-[210mm] border border-gray-200 p-10 print:border-0 print:p-0" style={{ fontFamily: "Arial, sans-serif" }}>
        {(inv.paid || cancelled) && (
          <p
            className={`absolute right-12 top-40 rotate-[-12deg] border-4 px-4 py-1 text-3xl font-extrabold tracking-widest opacity-70 ${
              cancelled ? "border-gray-500 text-gray-500" : "border-green-700 text-green-700"
            }`}
          >
            {cancelled ? "BATAL" : "LUNAS"}
          </p>
        )}
        <header className="flex items-start justify-between border-b-2 border-black pb-4">
          <div>
            <p className="text-2xl font-extrabold tracking-wide">HUNAY</p>
            <p className="text-sm font-semibold">CV. Dua Putri Sholehah</p>
            <p className="text-xs text-gray-700 max-w-xs">{SENDER.address}</p>
            <p className="text-xs text-gray-700">
              WA {SENDER.phone} · {CONTACT_EMAIL}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold">INVOICE</p>
            <p className="text-sm font-mono">{inv.number}</p>
            <p className="text-xs text-gray-700">Tanggal: {issue}</p>
            <p className="text-xs text-gray-700">Jatuh tempo: {due}</p>
            {inv.orderNumber && <p className="text-xs text-gray-700">No. pesanan: {inv.orderNumber}</p>}
          </div>
        </header>

        <section className="py-4 text-sm">
          <p className="text-xs font-bold uppercase text-gray-600">Ditagihkan kepada</p>
          <p className="font-semibold">{inv.customerName}</p>
          {inv.company && <p>{inv.company}</p>}
          {inv.phone && <p>{inv.phone}</p>}
          {inv.address && <p className="whitespace-pre-line">{inv.address}</p>}
        </section>

        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-y border-black text-left">
              <th className="py-2 pr-2 w-8">No</th>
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
                <td className="py-2 pr-2">{i.name}</td>
                <td className="py-2 pr-2 text-right">{i.quantity} pcs</td>
                <td className="py-2 pr-2 text-right">{formatIDR(i.listPrice ?? i.price)}</td>
                <td className="py-2 text-right">{formatIDR((i.listPrice ?? i.price) * i.quantity)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-3 ml-auto w-64 text-sm space-y-1">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatIDR(inv.subtotal)}</span>
          </p>
          {inv.discount > 0 && (
            <p className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatIDR(inv.discount)}</span>
            </p>
          )}
          {inv.shippingCost > 0 && (
            <p className="flex justify-between">
              <span>Ongkir</span>
              <span>{formatIDR(inv.shippingCost)}</span>
            </p>
          )}
          <p className="flex justify-between border-t border-black pt-1 text-base font-bold">
            <span>Total tagihan</span>
            <span>{formatIDR(inv.total)}</span>
          </p>
        </div>

        <section className="mt-6 text-sm space-y-1">
          <p className="text-xs font-bold uppercase text-gray-600">Pembayaran</p>
          {inv.paymentTerms && <p>{inv.paymentTerms}</p>}
          <p>Mohon dibayar paling lambat {due}.</p>
          {banks.map((b) => (
            <p key={`${b.name}${b.number}`}>
              Transfer ke <strong>{b.name}</strong> <span className="font-mono">{b.number}</span>
              {b.holder ? ` a.n. ${b.holder}` : ""}
            </p>
          ))}
          {inv.notes && <p className="whitespace-pre-line">{inv.notes}</p>}
        </section>

        <footer className="mt-12 flex justify-end text-sm">
          <div className="text-center w-48">
            <p>Hormat kami,</p>
            <div className="h-16" />
            <p className="border-t border-black pt-1 font-semibold">CV. Dua Putri Sholehah</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
