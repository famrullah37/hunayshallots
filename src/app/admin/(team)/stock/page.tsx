import { getProducts } from "@/actions/products";
import { setStock } from "@/actions/stock";
import { LOW_STOCK } from "@/lib/stock";
import StockAlert from "@/components/admin/StockAlert";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stok | Hunay Admin" };

function stockBadge(stock: number) {
  if (stock <= 0) return { text: "Habis", className: "bg-red-100 text-red-700" };
  if (stock <= LOW_STOCK) return { text: "Menipis", className: "bg-amber-100 text-amber-700" };
  return { text: "Aman", className: "bg-green-100 text-green-700" };
}

export default async function AdminStockPage() {
  const user = await requirePermission("viewStock");
  const canEdit = can(user.role, "editStock");
  const products = (await getProducts().catch(() => [])).sort((a, b) => a.stock - b.stock);

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Stok</h1>
      <p className="text-sm text-gray-500 mb-6">
        Satu stok untuk semua kanal: hunayshallots.com, bawanghunay.com, TikTok Shop, Shopee, dan penjualan langsung (POS). Stok
        berkurang otomatis saat pesanan diproses dan kembali jika pesanan dibatalkan. Isi jumlah hasil
        hitung fisik / produksi baru lalu klik Simpan.
      </p>

      <StockAlert products={products} />

      {products.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">Belum ada produk.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Produk</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Stok</th>
                <th className="px-4 py-3 font-medium">Update stok</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {products.map((p) => {
                const badge = stockBadge(p.stock);
                return (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">{p.nameId}</p>
                      {!p.isActive && <p className="text-xs text-gray-400">Nonaktif</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge.className}`}>{badge.text}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-gray-900">{p.stock}</td>
                    <td className="px-4 py-3">
                      {canEdit ? (
                      <form action={setStock.bind(null, p.id)} className="flex items-center gap-2">
                        <input
                          name="stock"
                          type="number"
                          min={0}
                          defaultValue={Math.max(p.stock, 0)}
                          required
                          className="w-24 border border-gray-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-green-500"
                          aria-label={`Stok ${p.nameId}`}
                        />
                        <button type="submit" className="px-3 py-1 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                          Simpan
                        </button>
                      </form>
                      ) : (
                        <span className="text-xs text-gray-400">Hanya lihat</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
