"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { createProductionOrder } from "@/actions/production";
import { formatQty } from "@/lib/materials";

type Option = { id: string; name: string; stock: number };
type Mat = { id: string; name: string; unit: string; stock: number };

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/** New PO: product, pieces, target date, note. Shows what the order needs against current stock. */
export default function ProductionOrderForm({
  products,
  recipes,
  materials,
  today,
}: {
  products: Option[];
  recipes: Record<string, { materialId: string; quantity: number }[]>;
  materials: Mat[];
  today: string;
}) {
  return (
    <ActionForm action={createProductionOrder} className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
      <Fields products={products} recipes={recipes} materials={materials} today={today} />
    </ActionForm>
  );
}

function Fields({
  products,
  recipes,
  materials,
  today,
}: {
  products: Option[];
  recipes: Record<string, { materialId: string; quantity: number }[]>;
  materials: Mat[];
  today: string;
}) {
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const pcs = Math.max(0, Math.round(Number(qty)) || 0);
  const recipe = productId ? (recipes[productId] ?? []) : [];
  const product = products.find((p) => p.id === productId);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem_10rem]">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Produk yang dikemas</span>
          <select name="productId" required value={productId} onChange={(e) => setProductId(e.target.value)} className={field}>
            <option value="">— pilih produk —</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (stok {p.stock})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Jumlah (pcs)</span>
          <input
            name="quantity"
            type="number"
            min={1}
            required
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            placeholder="mis. 100"
            className={field}
          />
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Target selesai</span>
          <input name="dueDate" type="date" min={today} className={field} />
        </label>
      </div>
      <label className="block">
        <span className="block text-xs text-gray-500 mb-1">Catatan untuk produksi (opsional)</span>
        <input name="note" maxLength={500} placeholder="mis. untuk pesanan reseller Surabaya" className={field} />
      </label>

      {product && pcs > 0 && (
        <div className="rounded-lg bg-gray-50 p-3 text-sm">
          {recipe.length === 0 ? (
            <p className="text-amber-700">
              Resep kemasan untuk produk ini belum diisi, jadi bahan & kemasan tidak akan dikurangi saat PO selesai.
            </p>
          ) : (
            <>
              <p className="font-medium text-gray-700 mb-1">Kebutuhan untuk {pcs} pcs:</p>
              <ul className="space-y-0.5">
                {recipe.map((r) => {
                  const m = materials.find((x) => x.id === r.materialId);
                  if (!m) return null;
                  const need = r.quantity * pcs;
                  const short = need > m.stock;
                  return (
                    <li key={r.materialId} className={short ? "text-red-600" : "text-gray-600"}>
                      {m.name}: {formatQty(need)} {m.unit} (stok {formatQty(m.stock)} {m.unit}
                      {short ? `, kurang ${formatQty(need - m.stock)}` : ""})
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}

      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60">
        Kirim PO ke Produksi
      </SubmitButton>
    </>
  );
}
