import { requireAdmin } from "@/actions/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getQuotation, type QuotationItem } from "@/actions/quotations";
import QuotationForm from "@/components/admin/QuotationForm";
import { addDays, toWibDate } from "@/lib/period";
import { DEFAULT_PAYMENT_TERMS, DEFAULT_VALID_DAYS } from "@/lib/quotation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ubah Quotation | Hunay Admin" };

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  // Checked here too, not only in the (owner) layout: a page must not rely on its layout for auth.
  await requireAdmin();
  const { id } = await params;
  const q = await getQuotation(id);
  if (!q || q.status === "diterima") notFound();
  const products = await prisma.product.findMany({
    where: { OR: [{ isActive: true }, { showInPos: true }] },
    select: { id: true, nameId: true, price: true, resellerPrice: true, stock: true },
    orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
  });
  return (
    <div className="max-w-4xl">
      <Link href={`/admin/quotation/${q.number}`} className="text-sm text-green-700 hover:underline">
        ← {q.number}
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-6">Ubah quotation {q.number}</h1>
      <QuotationForm
        // Quotations go to resellers / bulk buyers: the reseller price is the starting price.
        products={products.map((p) => ({ id: p.id, name: p.nameId, price: p.resellerPrice ?? p.price, stock: p.stock }))}
        defaultValidUntil={addDays(toWibDate(new Date()), DEFAULT_VALID_DAYS)}
        defaultTerms={DEFAULT_PAYMENT_TERMS}
        quotation={{
          id: q.id,
          customerName: q.customerName,
          company: q.company,
          phone: q.phone,
          address: q.address,
          items: (q.items as QuotationItem[]).map((i) => ({ productId: i.productId, quantity: i.quantity, price: i.price })),
          shippingCost: q.shippingCost,
          discount: q.discount,
          paymentTerms: q.paymentTerms,
          notes: q.notes,
          validUntil: toWibDate(q.validUntil),
        }}
      />
    </div>
  );
}
