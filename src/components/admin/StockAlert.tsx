import Link from "next/link";
import { LOW_STOCK } from "@/lib/stock";

// Warning shown on the dashboard and orders page until admins update the stock.
export default function StockAlert({ products }: { products: { nameId: string; stock: number; isActive: boolean }[] }) {
  const active = products.filter((p) => p.isActive);
  const empty = active.filter((p) => p.stock <= 0);
  const low = active.filter((p) => p.stock > 0 && p.stock <= LOW_STOCK);
  if (empty.length === 0 && low.length === 0) return null;

  return (
    <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-semibold">
        {empty.length > 0 && `${empty.length} produk stok habis`}
        {empty.length > 0 && low.length > 0 && " · "}
        {low.length > 0 && `${low.length} produk stok menipis (≤ ${LOW_STOCK})`}
      </p>
      <p className="mt-1 text-red-700">
        {[...empty, ...low].map((p) => `${p.nameId} (${p.stock})`).join(", ")}
      </p>
      <Link href="/admin/stock" className="mt-2 inline-block font-semibold underline">
        Lihat stok →
      </Link>
    </div>
  );
}
