import type { Metadata } from "next";
import Link from "next/link";
import SpecSheetView from "@/components/SpecSheetView";
import PrintButton from "@/components/admin/PrintButton";
import { getSpecSheet } from "@/lib/spec-sheet";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://hunayshallots.com";

export const revalidate = 3600; // also refreshed when the admin saves it

export const metadata: Metadata = {
  title: "Product Specification Sheet | Hunay Fried Shallots",
  description: "Specification of Hunay crispy fried shallots and fried garlic: ingredients, shelf life, packs, MOQ, certifications and export terms.",
  alternates: { canonical: `${BASE_URL}/spec-sheet` },
};

export default async function SpecSheetPage() {
  const sheet = await getSpecSheet();
  return (
    <main className="min-h-screen bg-gray-100 py-6 print:bg-white print:py-0">
      <style>{"@page { size: A4; margin: 14mm 16mm; } @media print { .spec-sheet { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-3 px-2 print:hidden">
        <Link href="/wholesale" className="text-sm font-semibold text-green-800 hover:underline">
          ← Wholesale &amp; export
        </Link>
        <PrintButton label="Download PDF / Print" />
      </div>
      <div className="shadow-sm print:shadow-none">
        <SpecSheetView sheet={sheet} />
      </div>
    </main>
  );
}
