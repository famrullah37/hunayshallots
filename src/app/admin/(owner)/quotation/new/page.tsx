import { requireAdmin } from "@/actions/auth";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import QuotationForm from "@/components/admin/QuotationForm";
import { addDays, toWibDate } from "@/lib/period";
import { DEFAULT_PAYMENT_TERMS, DEFAULT_VALID_DAYS } from "@/lib/quotation";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buat Quotation | Hunay Admin" };

export default async function NewQuotationPage() {
  // Checked here too, not only in the (owner) layout: a page must not rely on its layout for auth.
  await requireAdmin();
  const products = await prisma.product.findMany({
    where: { OR: [{ isActive: true }, { showInPos: true }] },
    select: { id: true, nameId: true, price: true, resellerPrice: true, stock: true },
    orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
  });
  return (
    <div className="max-w-4xl">
      <Link href="/admin/quotation" className="text-sm text-green-700 hover:underline">
        ← Quotation
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-6">Buat quotation</h1>
      <QuotationForm
        // Quotations go to resellers / bulk buyers: the reseller price is the starting price.
        products={products.map((p) => ({ id: p.id, name: p.nameId, price: p.resellerPrice ?? p.price, stock: p.stock }))}
        defaultValidUntil={addDays(toWibDate(new Date()), DEFAULT_VALID_DAYS)}
        defaultTerms={DEFAULT_PAYMENT_TERMS}
      />
    </div>
  );
}
