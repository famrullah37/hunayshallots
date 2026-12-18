import Link from "next/link";
import { getProducts } from "@/actions/products";
import { isPaket } from "@/lib/paket";
import { createMarketplaceOrder } from "@/actions/marketplace";
import { requirePermission } from "@/actions/auth";
import { getPlatformFeeRates } from "@/actions/costs";
import MarketplaceOrderForm from "@/components/admin/MarketplaceOrderForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Catat Pesanan Marketplace / POS | Hunay Admin" };

export default async function NewMarketplaceOrderPage({ searchParams }: { searchParams: Promise<{ stok?: string }> }) {
  await requirePermission("recordManualOrders");
  const { stok } = await searchParams;
  const [products, feeRates] = await Promise.all([getProducts().catch(() => []), getPlatformFeeRates()]);
  return (
    <div className="max-w-3xl">
      <Link href="/admin/orders" className="text-sm text-gray-500 hover:text-green-700">← Pesanan</Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Catat Pesanan TikTok Shop / Shopee / POS</h1>
      <p className="text-sm text-gray-500 mb-6">
        Stok otomatis berkurang jika status Diproses, Dikirim, atau Selesai. Barang yang stoknya habis tidak bisa diproses.
      </p>
      {stok && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          ⚠ Pesanan belum dicatat. {stok.slice(0, 300)} Kurangi jumlahnya, atau catat dengan status Baru lalu proses setelah stok ada.
        </div>
      )}
      <MarketplaceOrderForm
        products={products.filter((p) => !isPaket(p.category)).map((p) => ({ id: p.id, nameId: p.nameId, price: p.price, resellerPrice: p.resellerPrice, stock: p.stock }))}
        action={createMarketplaceOrder}
        feeRates={feeRates}
      />
    </div>
  );
}
