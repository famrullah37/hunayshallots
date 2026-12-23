import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/actions/auth";
import { getExportDeal } from "@/actions/exports";
import { prisma } from "@/lib/prisma";
import { toWibDate } from "@/lib/period";
import ExportDealForm from "@/components/admin/ExportDealForm";
import type { ExportItem } from "@/lib/export-docs";

export const dynamic = "force-dynamic";

export default async function EditExportDealPage({ params }: { params: Promise<{ number: string }> }) {
  await requireAdmin();
  const { number } = await params;
  const d = await getExportDeal(number);
  if (!d) notFound();
  if (!["draft", "quoted"].includes(d.status))
    return (
      <p className="text-gray-500">
        Sudah jadi Proforma Invoice, tidak bisa diubah.{" "}
        <Link href={`/admin/ekspor/${d.number}`} className="text-green-700 underline">
          Kembali
        </Link>
      </p>
    );
  const products = await prisma.product.findMany({ where: { NOT: { category: { in: ["dagangan", "paket"] } } }, select: { id: true, nameEn: true, weight: true, grossWeight: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] });
  return (
    <div className="max-w-6xl">
      <Link href={`/admin/ekspor/${d.number}`} className="text-sm text-green-700 hover:underline">
        ← {d.number}
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-4">Ubah penawaran {d.number}</h1>
      <ExportDealForm
        products={products.map((p) => ({ id: p.id, name: p.nameEn, weight: p.weight, grossWeight: p.grossWeight }))}
        deal={{ ...d, items: d.items as ExportItem[], validUntil: d.validUntil ? toWibDate(d.validUntil) : toWibDate(new Date()) }}
      />
    </div>
  );
}
