import type { ExportDeal } from "@/generated/prisma/client";
import { exportTotals, usd, usdInWords, type ExportItem } from "@/lib/export-docs";
import type { ExportSettings } from "@/lib/export-settings";
import type { CompanyProfile } from "@/lib/company-profile";
import type { Signature } from "@/lib/signature";
import { COMPANY_NAME } from "@/lib/company";
import DocLetterhead from "@/components/admin/DocLetterhead";
import SignatureBlock from "@/components/admin/SignatureBlock";

export type ExportDocKind = "qe" | "pi" | "ci" | "pl";

const TITLE: Record<ExportDocKind, string> = { qe: "QUOTATION", pi: "PROFORMA INVOICE", ci: "COMMERCIAL INVOICE", pl: "PACKING LIST" };
const date = (d: Date | null | undefined) =>
  d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "-";
const kg = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} kg`;

/** One export document of a deal, printed on A4 in English. */
export default function ExportDocument({
  deal: d,
  kind,
  settings: s,
  company,
  phone,
  signature,
}: {
  deal: ExportDeal;
  kind: ExportDocKind;
  settings: ExportSettings;
  company: CompanyProfile;
  phone: string;
  signature: Signature;
}) {
  const items = d.items as ExportItem[];
  const t = exportTotals(items, d);
  const number = kind === "qe" ? d.number : kind === "pi" ? d.piNumber : d.ciNumber;
  const issued = kind === "qe" ? d.createdAt : kind === "pi" ? d.piDate : d.ciDate;
  const priced = kind !== "pl";
  const shipping = kind === "ci" || kind === "pl";

  return (
    <article className="bg-white text-black mx-auto max-w-[210mm] border border-gray-200 p-10 print:border-0 print:p-0" style={{ fontFamily: "Arial, sans-serif" }}>
      <header className="flex items-start justify-between border-b-2 border-black pb-4">
        <DocLetterhead company={company} phone={phone} lang="en" nib={s.nib || undefined} />
        <div className="text-right">
          <p className="text-xl font-bold">{TITLE[kind]}</p>
          <p className="text-sm font-mono">{number ?? "-"}</p>
          <p className="text-xs text-gray-700">Date: {date(issued)}</p>
          {kind === "qe" && <p className="text-xs text-gray-700">Valid until: {date(d.validUntil)}</p>}
          {kind !== "qe" && kind !== "pi" && d.piNumber && <p className="text-xs text-gray-700">Ref. PI: {d.piNumber}</p>}
        </div>
      </header>

      <section className="mt-4 grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="text-xs font-bold uppercase text-gray-600">{kind === "qe" ? "To" : "Buyer / Consignee"}</p>
          <p className="font-semibold">{d.buyerCompany}</p>
          {d.buyerName && <p>Attn: {d.buyerName}</p>}
          {d.buyerAddress && <p className="whitespace-pre-line">{d.buyerAddress}</p>}
          <p>{d.buyerCountry}</p>
          {(d.buyerEmail || d.buyerPhone) && <p className="text-xs text-gray-700">{[d.buyerEmail, d.buyerPhone].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className="space-y-0.5">
          <p className="text-xs font-bold uppercase text-gray-600">Terms</p>
          <p>
            <span className="text-gray-600">Incoterm:</span> {d.incoterm}
            {d.incoterm === "FOB" || d.incoterm === "FCA" || d.incoterm === "EXW" ? (d.portOfLoading ? ` ${d.portOfLoading}` : "") : d.destination ? ` ${d.destination}` : ""}
          </p>
          {d.portOfLoading && <p><span className="text-gray-600">Port of loading:</span> {d.portOfLoading}</p>}
          {d.destination && <p><span className="text-gray-600">Destination:</span> {d.destination}</p>}
          <p><span className="text-gray-600">Country of origin:</span> Indonesia</p>
          {d.paymentTerms && priced && <p><span className="text-gray-600">Payment:</span> {d.paymentTerms}</p>}
          {d.leadTime && kind !== "ci" && kind !== "pl" && <p><span className="text-gray-600">Lead time:</span> {d.leadTime}</p>}
          {shipping && (
            <>
              {d.vessel && <p><span className="text-gray-600">Vessel / flight:</span> {d.vessel}</p>}
              {d.containerNo && <p><span className="text-gray-600">Container / B/L / AWB:</span> {d.containerNo}</p>}
              {d.etd && <p><span className="text-gray-600">ETD:</span> {date(d.etd)}</p>}
            </>
          )}
        </div>
      </section>

      <table className="mt-5 w-full text-sm border-collapse">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="py-1.5 pr-2 w-8">No</th>
            <th className="py-1.5 pr-2">Description of goods</th>
            <th className="py-1.5 pr-2">HS code</th>
            <th className="py-1.5 pr-2 text-right">Qty</th>
            {priced ? (
              <>
                <th className="py-1.5 pr-2 text-right">Unit price</th>
                <th className="py-1.5 text-right">Amount</th>
              </>
            ) : (
              <>
                <th className="py-1.5 pr-2 text-right">Cartons</th>
                <th className="py-1.5 pr-2 text-right">Net weight</th>
                <th className="py-1.5 text-right">Gross weight</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((i, idx) => (
            <tr key={idx} className="border-b border-gray-200 align-top">
              <td className="py-1.5 pr-2">{idx + 1}</td>
              <td className="py-1.5 pr-2">{i.description}</td>
              <td className="py-1.5 pr-2 font-mono text-xs">{i.hsCode || "-"}</td>
              <td className="py-1.5 pr-2 text-right whitespace-nowrap">
                {i.quantity.toLocaleString("en-US")} {i.unit}
              </td>
              {priced ? (
                <>
                  <td className="py-1.5 pr-2 text-right whitespace-nowrap">{usd(i.unitPriceCents)}</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{usd(Math.round(i.unitPriceCents * i.quantity))}</td>
                </>
              ) : (
                <>
                  <td className="py-1.5 pr-2 text-right">{i.cartons || "-"}</td>
                  <td className="py-1.5 pr-2 text-right whitespace-nowrap">{kg(i.netKg)}</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{kg(i.grossKg)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {priced ? (
        <div className="mt-3 ml-auto w-72 text-sm space-y-1">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span>{usd(t.subtotal)}</span>
          </p>
          {d.freightCents > 0 && (
            <p className="flex justify-between">
              <span>Freight</span>
              <span>{usd(d.freightCents)}</span>
            </p>
          )}
          {d.insuranceCents > 0 && (
            <p className="flex justify-between">
              <span>Insurance</span>
              <span>{usd(d.insuranceCents)}</span>
            </p>
          )}
          {d.discountCents > 0 && (
            <p className="flex justify-between">
              <span>Discount</span>
              <span>-{usd(d.discountCents)}</span>
            </p>
          )}
          <p className="flex justify-between border-t border-black pt-1 text-base font-bold">
            <span>Total {d.incoterm}</span>
            <span>{usd(d.totalCents)}</span>
          </p>
        </div>
      ) : (
        <div className="mt-3 ml-auto w-72 text-sm space-y-1">
          <p className="flex justify-between">
            <span>Total cartons</span>
            <span>{t.cartons || "-"}</span>
          </p>
          <p className="flex justify-between">
            <span>Total net weight</span>
            <span>{kg(t.netKg)}</span>
          </p>
          <p className="flex justify-between font-bold">
            <span>Total gross weight</span>
            <span>{kg(t.grossKg)}</span>
          </p>
        </div>
      )}
      {priced && <p className="mt-2 text-right text-sm italic">{usdInWords(d.totalCents)}</p>}

      <section className="mt-6 text-sm space-y-1">
        {kind === "pi" && (
          <>
            <p className="text-xs font-bold uppercase text-gray-600">Bank details (T/T)</p>
            {s.bankName ? (
              <>
                <p>Beneficiary: {s.bankHolder || COMPANY_NAME}</p>
                <p>Bank: {s.bankName}</p>
                <p>Account no.: <span className="font-mono">{s.bankAccount || "-"}</span></p>
                <p>SWIFT: <span className="font-mono">{s.swift || "-"}</span></p>
                {s.bankAddress && <p>Bank address: {s.bankAddress}</p>}
              </>
            ) : (
              <p className="print:hidden text-red-600">⚠ Data rekening ekspor belum diisi (Pengaturan → Ekspor).</p>
            )}
          </>
        )}
        {kind === "ci" && <p>We hereby certify that the goods described above are of Indonesian origin and that this invoice is true and correct.</p>}
        {kind === "qe" && <p>Prices are in US dollars. This quotation is valid until {date(d.validUntil)}.</p>}
        {d.notes && <p className="whitespace-pre-line">{d.notes}</p>}
      </section>

      <footer className="mt-12 flex justify-end text-sm">
        <SignatureBlock signature={signature} stampAuto={company.stampAuto} heading={kind === "qe" ? "Sincerely," : "Authorized signature,"} />
      </footer>
    </article>
  );
}
