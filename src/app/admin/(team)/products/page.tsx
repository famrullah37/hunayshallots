import Link from "next/link";
import Image from "next/image";
import { deleteProduct } from "@/actions/products";
import { getProducts } from "@/lib/catalog";
import { requirePermission } from "@/actions/auth";
import DeleteButton from "@/components/admin/DeleteButton";
import { getProductCosts } from "@/actions/costs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Produk | Hunay Admin" };

export default async function AdminProductsPage() {
  const user = await requirePermission("products");
  const isAdmin = user.role === "admin";
  const [products, costs] = await Promise.all([
    getProducts().catch(() => []),
    isAdmin ? getProductCosts() : Promise.resolve(new Map<string, number>()),
  ]);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Produk ({products.length})</h1>
        <Link
          href="/admin/products/new"
          className="px-4 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition"
        >
          + Tambah Produk
        </Link>
      </div>

      {products.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          Belum ada produk. <Link href="/admin/products/new" className="text-green-700 underline">Tambah sekarang</Link>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Produk</th>
                <th className="px-4 py-3 font-medium">Harga</th>
                {isAdmin && <th className="px-4 py-3 font-medium">HPP</th>}
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Urutan</th>
                <th className="px-4 py-3 font-medium">Tampil di</th>
                <th className="px-4 py-3 font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {products.map((product) => (
                <tr key={product.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {product.imageUrl ? (
                        <div className="relative w-10 h-10 rounded-lg overflow-hidden flex-shrink-0">
                          <Image src={product.imageUrl} alt={product.nameId} fill className="object-cover" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-gray-200 flex items-center justify-center text-gray-400 flex-shrink-0">
                          📦
                        </div>
                      )}
                      <div>
                        <p className="font-medium text-gray-900">
                          {product.code && <span className="mr-1.5 font-mono text-xs text-gray-500">{product.code}</span>}
                          {product.nameId}
                        </p>
                        <p className="text-gray-400 text-xs">{product.nameEn}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    Rp {product.price.toLocaleString("id-ID")}
                    {product.exportPrice != null && (
                      <p className="text-xs text-gray-400">
                        Ekspor: Rp {product.exportPrice.toLocaleString("id-ID")}
                      </p>
                    )}
                    {product.resellerPrice != null && (
                      <p className="text-xs text-gray-400">
                        Reseller: Rp {product.resellerPrice.toLocaleString("id-ID")}
                      </p>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      {costs.has(product.id) ? (
                        <>
                          <span className="text-gray-700">Rp {costs.get(product.id)!.toLocaleString("id-ID")}</span>
                          {product.price > 0 && (
                            <p className="text-xs text-gray-400">
                              untung Rp {(product.price - costs.get(product.id)!).toLocaleString("id-ID")} (
                              {Math.round(((product.price - costs.get(product.id)!) / product.price) * 100)}%)
                            </p>
                          )}
                        </>
                      ) : (
                        <Link href={`/admin/products/${product.id}/edit`} className="text-xs font-semibold text-amber-700 hover:underline">
                          Belum diisi
                        </Link>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 text-gray-600">{product.category}</td>
                  <td className="px-4 py-3 text-gray-600">{product.sortOrder}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${product.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                      {product.isActive ? "Website" : "Tidak di website"}
                    </span>
                    {product.showInPos && (
                      <span className="ml-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">POS</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/admin/products/${product.id}/edit`}
                        className="text-blue-600 hover:underline"
                      >
                        Edit
                      </Link>
                      {isAdmin && (
                        <DeleteButton
                          action={deleteProduct.bind(null, product.id)}
                          confirmMessage={`Hapus produk "${product.nameId}"? Tindakan ini tidak bisa dibatalkan.`}
                          className="text-red-500 hover:underline"
                        >
                          Hapus
                        </DeleteButton>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
