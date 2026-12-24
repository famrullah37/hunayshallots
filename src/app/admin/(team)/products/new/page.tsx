import { createProduct } from "@/actions/products";
import { requirePermission } from "@/actions/auth";
import ProductForm from "@/components/admin/ProductForm";
import Link from "next/link";
import { takenItemCodes } from "@/lib/item-code-server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tambah Produk | Hunay Admin" };

export default async function NewProductPage() {
  const user = await requirePermission("products");
  const taken = await takenItemCodes();
  return (
    <div>
      <div className="flex items-center gap-3 mb-6">
        <Link href="/admin/products" className="text-gray-500 hover:text-gray-700">← Kembali</Link>
        <h1 className="text-2xl font-bold text-gray-900">Tambah Produk Baru</h1>
      </div>
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <ProductForm takenCodes={taken} action={createProduct} submitLabel="Simpan Produk" uploadKey={process.env.CLOUDINARY_API_KEY} costPrice={user.role === "admin" ? null : undefined} />
      </div>
    </div>
  );
}
