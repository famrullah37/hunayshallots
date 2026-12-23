import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { prisma } from "@/lib/prisma";
import { getExportSettings } from "@/lib/export-settings";
import { addDays, toWibDate } from "@/lib/period";
import ExportDealForm from "@/components/admin/ExportDealForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Penawaran ekspor baru | Hunay Admin" };

/** New export quotation; ?rfq=<inquiry id> fills the buyer from an RFQ of the website. */
export default async function NewExportDealPage({ searchParams }: { searchParams: Promise<{ rfq?: string }> }) {
  await requireAdmin();
  const { rfq } = await searchParams;
  const [s, products, inquiry] = await Promise.all([
    getExportSettings(),
    prisma.product.findMany({ where: { NOT: { category: { in: ["dagangan", "paket"] } } }, select: { id: true, nameEn: true, weight: true, grossWeight: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    rfq ? prisma.inquiry.findUnique({ where: { id: rfq } }) : Promise.resolve(null),
  ]);
  return (
    <div className="max-w-6xl">
      <Link href="/admin/ekspor" className="text-sm text-green-700 hover:underline">
        ← Dokumen Ekspor
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-1">Penawaran ekspor baru</h1>
      {inquiry && (
        <p className="text-sm text-gray-500 mb-4">
          Dari RFQ {inquiry.name} ({inquiry.company}, {inquiry.country}): {inquiry.product}
          {inquiry.volume ? ` · ${inquiry.volume}` : ""}
          {inquiry.packaging ? ` · ${inquiry.packaging}` : ""}
        </p>
      )}
      <ExportDealForm
        products={products.map((p) => ({ id: p.id, name: p.nameEn, weight: p.weight, grossWeight: p.grossWeight }))}
        deal={{
          inquiryId: inquiry?.id ?? null,
          buyerCompany: inquiry?.company ?? "",
          buyerName: inquiry?.name ?? null,
          buyerEmail: inquiry?.email ?? null,
          buyerPhone: inquiry?.phone ?? null,
          buyerAddress: null,
          buyerCountry: inquiry?.country ?? "",
          incoterm: s.incoterm,
          portOfLoading: s.port,
          destination: null,
          paymentTerms: s.terms || null,
          leadTime: s.leadTime || null,
          validUntil: addDays(toWibDate(new Date()), 30),
          items: [],
          freightCents: 0,
          insuranceCents: 0,
          discountCents: 0,
          notes: null,
        }}
      />
    </div>
  );
}
