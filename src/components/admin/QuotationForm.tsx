"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { saveQuotation } from "@/actions/quotations";
import { formatIDR } from "@/lib/currency";

type Product = { id: string; name: string; price: number; stock: number };
type Line = { key: number; productId: string; qty: string; price: string };
export type QuotationValues = {
  id: string;
  customerName: string;
  company: string | null;
  phone: string | null;
  address: string | null;
  items: { productId: string; quantity: number; price: number }[];
  shippingCost: number;
  discount: number;
  paymentTerms: string | null;
  notes: string | null;
  validUntil: string;
};

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const cell = "w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";
const digits = (v: string) => v.replace(/\D/g, "");
const rp = (v: string) => (digits(v) ? Number(digits(v)).toLocaleString("id-ID") : "");

/** Quotation for a local buyer: buyer, product lines (price from the product, editable), costs, terms. */
export default function QuotationForm(props: { products: Product[]; defaultValidUntil: string; defaultTerms: string; quotation?: QuotationValues }) {
  return (
    <ActionForm action={saveQuotation} className="space-y-5">
      <Fields {...props} />
    </ActionForm>
  );
}

function Fields({ products, defaultValidUntil, defaultTerms, quotation: q }: { products: Product[]; defaultValidUntil: string; defaultTerms: string; quotation?: QuotationValues }) {
  const [lines, setLines] = useState<Line[]>(
    q?.items.length
      ? q.items.map((i, k) => ({ key: k + 1, productId: i.productId, qty: String(i.quantity), price: String(i.price) }))
      : [{ key: 1, productId: "", qty: "", price: "" }],
  );
  const [nextKey, setNextKey] = useState((q?.items.length ?? 1) + 1);
  const [shipping, setShipping] = useState(q?.shippingCost ? String(q.shippingCost) : "");
  const [discount, setDiscount] = useState(q?.discount ? String(q.discount) : "");
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((t, l) => t + (Number(digits(l.qty)) || 0) * (Number(digits(l.price)) || 0), 0);
  const total = Math.max(subtotal + (Number(digits(shipping)) || 0) - (Number(digits(discount)) || 0), 0);

  return (
    <>
      {q && <input type="hidden" name="id" value={q.id} />}
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Pembeli</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className={label}>Nama pembeli</span>
            <input name="customerName" required maxLength={120} defaultValue={q?.customerName} placeholder="mis. Bu Sari" className={field} />
          </label>
          <label>
            <span className={label}>Usaha / toko (opsional)</span>
            <input name="company" maxLength={120} defaultValue={q?.company ?? ""} placeholder="mis. Toko Sembako Makmur" className={field} />
          </label>
          <label>
            <span className={label}>No. HP / WhatsApp</span>
            <input name="phone" type="tel" maxLength={30} defaultValue={q?.phone ?? ""} placeholder="08…" className={field} />
          </label>
          <label>
            <span className={label}>Alamat (opsional)</span>
            <input name="address" maxLength={500} defaultValue={q?.address ?? ""} placeholder="kota / alamat kirim" className={field} />
          </label>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Produk</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-2 py-2 font-medium">Produk</th>
                <th className="px-2 py-2 font-medium w-24">Jumlah (pcs)</th>
                <th className="px-2 py-2 font-medium w-36">Harga / pcs (Rp)</th>
                <th className="px-2 py-2 font-medium w-32 text-right">Subtotal</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lines.map((l, i) => {
                const p = products.find((x) => x.id === l.productId);
                const sub = (Number(digits(l.qty)) || 0) * (Number(digits(l.price)) || 0);
                return (
                  <tr key={l.key}>
                    <td className="px-2 py-1.5">
                      <select
                        name="productId"
                        value={l.productId}
                        onChange={(e) => {
                          const np = products.find((x) => x.id === e.target.value);
                          // Normal selling price as the starting point; a reseller price is typed over it.
                          set(l.key, { productId: e.target.value, price: np && !digits(l.price) ? String(np.price) : l.price });
                        }}
                        className={cell}
                        aria-label={`Produk baris ${i + 1}`}
                      >
                        <option value="">— pilih produk —</option>
                        {products.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name} (stok {x.stock})
                          </option>
                        ))}
                      </select>
                      {p && <p className="mt-0.5 text-xs text-gray-400">Harga normal {formatIDR(p.price)}</p>}
                    </td>
                    <td className="px-2 py-1.5">
                      <input name="quantity" inputMode="numeric" value={l.qty} onChange={(e) => set(l.key, { qty: digits(e.target.value) })} className={cell} aria-label={`Jumlah baris ${i + 1}`} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input name="price" inputMode="numeric" value={rp(l.price)} onChange={(e) => set(l.key, { price: e.target.value })} className={cell} aria-label={`Harga baris ${i + 1}`} />
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold whitespace-nowrap">{sub ? formatIDR(sub) : "—"}</td>
                    <td className="px-1 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}
                        className="text-gray-400 hover:text-red-600"
                        aria-label={`Hapus baris ${i + 1}`}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          onClick={() => {
            setLines((ls) => [...ls, { key: nextKey, productId: "", qty: "", price: "" }]);
            setNextKey((k) => k + 1);
          }}
          className="mt-2 text-sm font-semibold text-green-700 hover:underline"
        >
          + Tambah produk
        </button>

        <div className="mt-4 ml-auto max-w-xs space-y-2 text-sm">
          <p className="flex justify-between">
            <span className="text-gray-600">Subtotal</span>
            <span className="font-semibold">{formatIDR(subtotal)}</span>
          </p>
          <label className="flex items-center justify-between gap-3">
            <span className="text-gray-600">Ongkir</span>
            <input name="shippingCost" inputMode="numeric" value={rp(shipping)} onChange={(e) => setShipping(e.target.value)} placeholder="0" className={`${cell} w-36 text-right`} />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span className="text-gray-600">Diskon</span>
            <input name="discount" inputMode="numeric" value={rp(discount)} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className={`${cell} w-36 text-right`} />
          </label>
          <p className="flex justify-between border-t border-gray-200 pt-2 text-base">
            <span className="font-semibold">Total</span>
            <span className="font-bold text-green-700">{formatIDR(total)}</span>
          </p>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Syarat</h2>
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <label>
            <span className={label}>Berlaku sampai</span>
            <input name="validUntil" type="date" required defaultValue={q?.validUntil ?? defaultValidUntil} className={field} />
          </label>
          <label>
            <span className={label}>Pembayaran</span>
            <input name="paymentTerms" maxLength={300} defaultValue={q?.paymentTerms ?? defaultTerms} className={field} />
          </label>
        </div>
        <label className="mt-3 block">
          <span className={label}>Catatan untuk pembeli (opsional)</span>
          <textarea name="notes" rows={2} maxLength={1000} defaultValue={q?.notes ?? ""} placeholder="mis. harga khusus reseller, minimal order 20 pcs" className={field} />
        </label>
      </section>

      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60">
        {q ? "Simpan perubahan" : "Simpan quotation"}
      </SubmitButton>
    </>
  );
}
