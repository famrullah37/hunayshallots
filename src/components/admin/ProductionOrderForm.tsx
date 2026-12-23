"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { createProductionOrder } from "@/actions/production";
import { FRY_YIELD, formatQty, showQty } from "@/lib/materials";

type Option = { id: string; name: string; stock: number };
/** reserved = already promised to open POs (baru / dikerjakan). */
type Mat = { id: string; name: string; unit: string; kind: string; stock: number; reserved: number };

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * New PO: product, pieces, target date, note. Checks the recipe against the stock still free
 * (stock minus open POs), shows the most pieces possible, and holds a short PO unless ticked.
 */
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
  const [force, setForce] = useState(false);
  const pcs = Math.max(0, Math.round(Number(qty)) || 0);
  const recipe = productId ? (recipes[productId] ?? []) : [];
  const product = products.find((p) => p.id === productId);

  const lines = recipe.flatMap((r) => {
    const m = materials.find((x) => x.id === r.materialId);
    if (!m || r.quantity <= 0) return [];
    const free = Math.max(m.stock - m.reserved, 0);
    const need = r.quantity * pcs;
    return [{ m, need, free, short: need > free + 1e-9, maxPcs: Math.floor(free / r.quantity + 1e-9) }];
  });
  const maxPcs = lines.length ? Math.min(...lines.map((l) => l.maxPcs)) : null;
  const anyShort = lines.some((l) => l.short);
  const blocked = anyShort && !force;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem_10rem]">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Produk yang dikemas</span>
          <select
            name="productId"
            required
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setForce(false);
            }}
            className={field}
          >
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

      {product && (
        <div className={`rounded-lg p-3 text-sm ${anyShort ? "bg-red-50 border border-red-200" : "bg-gray-50"}`}>
          {recipe.length === 0 ? (
            <p className="text-amber-700">
              Resep kemasan untuk produk ini belum diisi, jadi stok tidak bisa dicek dan bahan & kemasan tidak akan dikurangi
              saat PO selesai. Isi dulu di menu Resep.
            </p>
          ) : (
            <>
              {maxPcs !== null && (
                <p className="mb-2 text-gray-700">
                  Bisa dibuat dari stok sekarang: <strong>maksimal {maxPcs} pcs</strong>
                  {maxPcs > 0 && pcs !== maxPcs && (
                    <button type="button" onClick={() => setQty(String(maxPcs))} className="ml-2 text-xs text-green-700 underline">
                      pakai {maxPcs} pcs
                    </button>
                  )}
                </p>
              )}
              {pcs > 0 && (
                <table className="w-full text-xs">
                  <thead className="text-gray-500 text-left">
                    <tr>
                      <th className="py-1 font-medium">Bahan</th>
                      <th className="py-1 font-medium text-right">Butuh</th>
                      <th className="py-1 font-medium text-right">Tersedia</th>
                      <th className="py-1 font-medium text-right"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map(({ m, need, free, short }) => (
                      <tr key={m.id} className={short ? "text-red-700 font-medium" : "text-gray-700"}>
                        <td className="py-0.5">{m.name}</td>
                        <td className="py-0.5 text-right whitespace-nowrap">
                          {showQty(need, m.unit, m.kind)}
                        </td>
                        <td className="py-0.5 text-right whitespace-nowrap">
                          {showQty(free, m.unit, m.kind)}
                          {m.reserved > 0 && (
                            <span className="text-gray-400">
                              {" "}
                              (stok {showQty(m.stock, m.unit, m.kind)}, dipesan PO lain {showQty(m.reserved, m.unit, m.kind)})
                            </span>
                          )}
                        </td>
                        <td className="py-0.5 text-right whitespace-nowrap">
                          {short ? `kurang ${showQty(need - free, m.unit, m.kind)}` : "✓"}
                          {short && m.kind === "hasil_produksi" && (
                            <span className="block font-normal text-gray-500">
                              ≈ goreng {formatQty((need - free) / FRY_YIELD)} {m.unit} bawang merah
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {pcs > 0 && anyShort && (
                <label className="mt-2 flex items-start gap-2 text-xs text-red-800">
                  <input type="checkbox" name="force" value="1" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5" />
                  Tetap kirim PO (mis. produksi akan goreng / beli kemasan dulu)
                </label>
              )}
            </>
          )}
        </div>
      )}

      <label className="flex items-center gap-2 text-xs text-gray-600">
        <input type="checkbox" name="dup" value="1" className="accent-green-600" />
        Tetap buat PO walaupun produk ini sudah punya PO berjalan / permintaan stok
      </label>
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60 aria-disabled:opacity-60">
        {blocked ? "Stok kurang — kurangi jumlah atau centang Tetap kirim" : "Kirim PO ke Produksi"}
      </SubmitButton>
    </>
  );
}
