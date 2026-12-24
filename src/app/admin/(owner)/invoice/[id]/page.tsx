import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/actions/auth";
import { cancelInvoice, getInvoice } from "@/actions/invoices";
import DeleteButton from "@/components/admin/DeleteButton";
import PrintButton from "@/components/admin/PrintButton";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { formatIDR } from "@/lib/currency";
import { decryptField } from "@/lib/field-crypto";
import { getAccountDefaults } from "@/lib/accounts-server";
import type { InvoiceItem } from "@/lib/invoice-server";
import { formatWibDate, toWibDate } from "@/lib/period";
import { CHANNEL_LABELS } from "@/lib/sales";
import { waDigits } from "@/lib/shipping";
import type { StockChannel } from "@/lib/stock";
import SignatureBlock from "@/components/admin/SignatureBlock";
import { getSignature } from "@/lib/signature";
import { terbilang } from "@/lib/terbilang";
import { getDocPhone } from "@/lib/doc-contact";
import DocLetterhead from "@/components/admin/DocLetterhead";
import { getCompanyProfile } from "@/lib/company-profile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice | Hunay Admin" };

/** The invoice as a printable A4 document (Cetak / simpan PDF), with its actions above it. */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("viewFinance");
  const { id } = await params;
  const inv = await getInvoice(id);
  if (!inv) notFound();
  const signature = await getSignature();
  const docPhone = await getDocPhone();
  const company = await getCompanyProfile();
  // DP / part payments already received for this order (Reseller): shown with what is left.
  const parts = inv.paid
    ? []
    : await prisma.orderInstallment.findMany({ where: { channel: inv.channel, orderRef: inv.orderRef }, orderBy: { paidAt: "asc" } });
  const partPaid = parts.reduce((s, p) => s + p.amount, 0);
  const rest = Math.max(inv.total - partPaid, 0);
  const items = inv.items as InvoiceItem[];
  const withCode = items.some((i) => i.code);
  const cancelled = inv.status === "batal";
  const today = toWibDate(new Date());
  const overdue = !inv.paid && !cancelled && toWibDate(inv.dueDate) < today;
  const issue = formatWibDate(toWibDate(inv.issueDate));
  const due = formatWibDate(toWibDate(inv.dueDate));
  // Where the buyer transfers to: accounts ticked "Tampil di invoice", else the account set for
  // Transfer payments. Never every account: personal or seller-balance accounts stay private.
  const ticked = await prisma.account.findMany({ where: { isActive: true, type: { not: "tunai" }, showOnInvoice: true }, orderBy: { sortOrder: "asc" } });
  const transferId = ticked.length ? null : (await getAccountDefaults()).transfer;
  const shown = ticked.length
    ? ticked
    : transferId
      ? await prisma.account.findMany({ where: { id: transferId, isActive: true, type: { not: "tunai" } } })
      : [];
  const banks = shown
    .map((a) => ({ name: a.bankName || a.name, number: decryptField(a.accountNumber), holder: decryptField(a.holderName) }))
    .filter((a) => a.number);
  // Buyers' phone and address only for admin / cashier / finance (the director sees the rest).
  const canSeeContact = can(user.role, "viewBuyerContact");
  const phone = canSeeContact ? waDigits(inv.phone ?? "") : "";
  const wa = [
    `Halo ${inv.customerName}, berikut invoice Hunay ${inv.number}:`,
    ...items.map((i) => `- ${i.name}: ${i.quantity} x ${formatIDR(i.listPrice ?? i.price)}`),
    inv.discount ? `Diskon: -${formatIDR(inv.discount)}` : "",
    inv.shippingCost ? `Ongkir: ${formatIDR(inv.shippingCost)}` : "",
    `Total: ${formatIDR(inv.total)}`,
    partPaid > 0 ? `Sudah dibayar: ${formatIDR(partPaid)}. Sisa: ${formatIDR(rest)}` : "",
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
          {!cancelled && can(user.role, "manageInvoices") && (!inv.paid || user.role === "admin") && (
            <DeleteButton
              action={cancelInvoice.bind(null, inv.id)}
              confirmMessage={
                inv.paid
                  ? `${inv.number} sudah LUNAS. Membatalkan invoice hanya membatalkan dokumennya: pesanan, Lunas, kas dan laporan tidak berubah. Lanjutkan?`
                  : `Batalkan ${inv.number}? Pesanannya bisa dibuatkan invoice baru. Pesanan, kas dan laporan tidak berubah.`
              }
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
          <DocLetterhead company={company} phone={docPhone} />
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
          {canSeeContact && inv.phone && <p>{inv.phone}</p>}
          {canSeeContact && inv.address && <p className="whitespace-pre-line">{inv.address}</p>}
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
          {parts.map((p) => (
            <p key={p.id} className="flex justify-between">
              <span>Dibayar {formatWibDate(toWibDate(p.paidAt))}</span>
              <span>− {formatIDR(p.amount)}</span>
            </p>
          ))}
          {partPaid > 0 && (
            <p className="flex justify-between border-t border-black pt-1 text-base font-bold">
              <span>Sisa tagihan</span>
              <span>{formatIDR(rest)}</span>
            </p>
          )}
        </div>
        <p className="mt-2 text-right text-sm">
          <span className="font-semibold">Terbilang{partPaid > 0 ? " (total)" : ""}:</span> <em>{terbilang(inv.total)}</em>
          {partPaid > 0 && (
            <>
              <br />
              <span className="font-semibold">Terbilang (sisa):</span> <em>{terbilang(rest)}</em>
            </>
          )}
        </p>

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
          {banks.length === 0 && (
            <p className="print:hidden text-red-600">
              ⚠ Rekening tujuan belum tampil: centang <strong>Tampil di invoice</strong> pada rekening usaha di Akun Kas, Bank &amp;
              QRIS (tidak ikut tercetak).
            </p>
          )}
          {inv.notes && <p className="whitespace-pre-line">{inv.notes}</p>}
        </section>

        <footer className="mt-12 flex justify-end text-sm">
          <SignatureBlock signature={signature} stampAuto={company.stampAuto} />
        </footer>
      </article>
    </div>
  );
}
