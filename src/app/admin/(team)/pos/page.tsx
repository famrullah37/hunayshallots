import Link from "next/link";
import { getProducts } from "@/actions/products";
import { requirePermission } from "@/actions/auth";
import PosScreen from "@/components/admin/PosScreen";

export const dynamic = "force-dynamic";
export const metadata = { title: "POS · Kasir | Hunay Admin" };

export default async function PosPage() {
  await requirePermission("recordManualOrders");
  const products = await getProducts().catch(() => []);
  // Only products marked "Tampilkan di Kasir"; website-only products stay out. Products
  // hidden from the website can still be sold at the shop.
  const list = products
    .filter((p) => p.showInPos)
    .sort((a, b) => Number(b.isActive) - Number(a.isActive))
    .map((p) => ({ id: p.id, name: p.nameId, price: p.price, stock: p.stock, imageUrl: p.imageUrl, category: p.category }));
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 print:hidden">
        <h1 className="text-2xl font-bold text-gray-900">🏪 Kasir (POS)</h1>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/admin/orders/new" className="text-sm text-green-700 font-semibold hover:underline">
            Catat pesanan TikTok Shop / Shopee →
          </Link>
          <Link href="/admin/pos/tutup" className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-700">
            🔒 Tutup Kasir
          </Link>
        </div>
      </div>
      <PosScreen products={list} />
    </div>
  );
}
