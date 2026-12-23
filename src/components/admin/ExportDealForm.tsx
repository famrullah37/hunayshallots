"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { saveExportDeal } from "@/actions/exports";
import { INCOTERMS, type ExportItem } from "@/lib/export-docs";

type Product = { id: string; name: string; weight: number; grossWeight: number | null };
type Line = { key: number; productId: string; description: string; hsCode: string; unit: string; qty: string; price: string; cartons: string; netKg: string; grossKg: string };
export type ExportDealValues = {
  id?: string;
  inquiryId?: string | null;
  buyerCompany: string;
  buyerName: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  buyerAddress: string | null;
  buyerCountry: string;
  incoterm: string;
  portOfLoading: string | null;
  destination: string | null;
  paymentTerms: string | null;
  leadTime: string | null;
  validUntil: string;
  items: ExportItem[];
  freightCents: number;
  insuranceCents: number;
  discountCents: number;
  notes: string | null;
};

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const cell = "w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";
const n = (v: string) => Number(String(v).replace(",", ".")) || 0;
const money = (c: number) => c.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blank = (key: number): Line => ({ key, productId: "", description: "", hsCode: "", unit: "pcs", qty: "", price: "", cartons: "", netKg: "", grossKg: "" });

/** Export quotation in USD: buyer, Incoterm and ports, product lines with HS code, weights and cartons for the packing list. */
export default function ExportDealForm({ products, deal }: { products: Product[]; deal: ExportDealValues }) {
  const [lines, setLines] = useState<Line[]>(
    deal.items.length
      ? deal.items.map((i, k) => ({
          key: k + 1,
          productId: i.productId,
          description: i.description,
          hsCode: i.hsCode,
          unit: i.unit,
          qty: String(i.quantity),
          price: (i.unitPriceCents / 100).toFixed(2),
          cartons: i.cartons ? String(i.cartons) : "",
          netKg: i.netKg ? String(i.netKg) : "",
          grossKg: i.grossKg ? String(i.grossKg) : "",
        }))
      : [blank(1)],
  );
  const [nextKey, setNextKey] = useState(lines.length + 1);
  const [freight, setFreight] = useState(deal.freightCents ? (deal.freightCents / 100).toFixed(2) : "");
  const [insurance, setInsurance] = useState(deal.insuranceCents ? (deal.insuranceCents / 100).toFixed(2) : "");
  const [discount, setDiscount] = useState(deal.discountCents ? (deal.discountCents / 100).toFixed(2) : "");
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const subtotal = lines.reduce((t, l) => t + n(l.qty) * n(l.price), 0);
  const total = Math.max(subtotal + n(freight) + n(insurance) - n(discount), 0);

  return (
    <ActionForm action={saveExportDeal} className="space-y-5">
      {deal.id && <input type="hidden" name="id" value={deal.id} />}
      {deal.inquiryId && <input type="hidden" name="inquiryId" value={deal.inquiryId} />}

      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Buyer</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className={label}>Perusahaan pembeli *</span>
            <input name="buyerCompany" required maxLength={160} defaultValue={deal.buyerCompany} className={field} />
          </label>
          <label>
            <span className={label}>Negara *</span>
            <input name="buyerCountry" required maxLength={80} defaultValue={deal.buyerCountry} className={field} />
          </label>
          <label>
            <span className={label}>Nama kontak</span>
            <input name="buyerName" maxLength={120} defaultValue={deal.buyerName ?? ""} className={field} />
          </label>
          <label>
            <span className={label}>Email</span>
            <input name="buyerEmail" type="email" maxLength={160} defaultValue={deal.buyerEmail ?? ""} className={field} />
          </label>
          <label>
            <span className={label}>Telepon / WhatsApp</span>
            <input name="buyerPhone" maxLength={40} defaultValue={deal.buyerPhone ?? ""} className={field} />
          </label>
          <label className="sm:col-span-2">
            <span className={label}>Alamat lengkap (untuk PI / CI)</span>
            <textarea name="buyerAddress" rows={2} maxLength={500} defaultValue={deal.buyerAddress ?? ""} className={field} />
          </label>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Terms</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className={label}>Incoterm *</span>
            <select name="incoterm" defaultValue={deal.incoterm} className={field}>
              {INCOTERMS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={label}>Port of loading</span>
            <input name="portOfLoading" maxLength={120} defaultValue={deal.portOfLoading ?? ""} className={field} />
          </label>
          <label>
            <span className={label}>Destination (port / place)</span>
            <input name="destination" maxLength={120} defaultValue={deal.destination ?? ""} className={field} />
          </label>
          <label className="sm:col-span-2">
            <span className={label}>Payment terms</span>
            <input name="paymentTerms" maxLength={500} defaultValue={deal.paymentTerms ?? ""} placeholder="e.g. T/T 30% deposit, 70% before shipment" className={field} />
          </label>
          <label>
            <span className={label}>Lead time</span>
            <input name="leadTime" maxLength={120} defaultValue={deal.leadTime ?? ""} placeholder="e.g. 14–21 days after deposit" className={field} />
          </label>
          <label>
            <span className={label}>Valid until</span>
            <input name="validUntil" type="date" defaultValue={deal.validUntil} className={field} />
          </label>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5 overflow-x-auto">
        <h2 className="font-semibold text-gray-900 mb-3">Products (USD)</h2>
        <table className="w-full text-sm min-w-[900px]">
          <thead className="text-left text-xs text-gray-500">
            <tr>
              <th className="pb-2 font-medium">Produk</th>
              <th className="pb-2 font-medium">Description (EN)</th>
              <th className="pb-2 font-medium w-24">HS code</th>
              <th className="pb-2 font-medium w-20">Qty (pcs)</th>
              <th className="pb-2 font-medium w-24">USD / pcs</th>
              <th className="pb-2 font-medium w-20">Cartons</th>
              <th className="pb-2 font-medium w-20">Net kg</th>
              <th className="pb-2 font-medium w-20">Gross kg</th>
              <th className="pb-2 font-medium w-24 text-right">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className="align-top">
                <td className="pr-2 pb-2">
                  <input type="hidden" name="unit" value={l.unit} />
                  <select
                    name="productId"
                    value={l.productId}
                    onChange={(e) => {
                      const p = products.find((x) => x.id === e.target.value);
                      set(l.key, { productId: e.target.value, description: l.description || p?.name || "" });
                    }}
                    className={cell}
                  >
                    <option value="">— pilih —</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="pr-2 pb-2">
                  <input name="description" value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} maxLength={200} className={cell} />
                </td>
                <td className="pr-2 pb-2">
                  <input name="hsCode" value={l.hsCode} onChange={(e) => set(l.key, { hsCode: e.target.value })} maxLength={20} className={cell} />
                </td>
                <td className="pr-2 pb-2">
                  <input
                    name="quantity"
                    inputMode="numeric"
                    value={l.qty}
                    onChange={(e) => {
                      const qty = e.target.value.replace(/\D/g, "");
                      const p = products.find((x) => x.id === l.productId);
                      // Weights follow the product (net / gross grams) until typed by hand.
                      const patch: Partial<Line> = { qty };
                      if (p && !l.netKg) patch.netKg = ((p.weight * (Number(qty) || 0)) / 1000).toFixed(2);
                      if (p && !l.grossKg) patch.grossKg = (((p.grossWeight ?? p.weight) * (Number(qty) || 0)) / 1000).toFixed(2);
                      set(l.key, patch);
                    }}
                    className={cell}
                  />
                </td>
                <td className="pr-2 pb-2">
                  <input name="unitPrice" inputMode="decimal" value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} className={cell} />
                </td>
                <td className="pr-2 pb-2">
                  <input name="cartons" inputMode="numeric" value={l.cartons} onChange={(e) => set(l.key, { cartons: e.target.value.replace(/\D/g, "") })} className={cell} />
                </td>
                <td className="pr-2 pb-2">
                  <input name="netKg" inputMode="decimal" value={l.netKg} onChange={(e) => set(l.key, { netKg: e.target.value })} className={cell} />
                </td>
                <td className="pr-2 pb-2">
                  <input name="grossKg" inputMode="decimal" value={l.grossKg} onChange={(e) => set(l.key, { grossKg: e.target.value })} className={cell} />
                </td>
                <td className="pb-2 text-right tabular-nums pt-2">{money(n(l.qty) * n(l.price))}</td>
                <td className="pl-2 pb-2">
                  {lines.length > 1 && (
                    <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="text-red-600 text-xs hover:underline pt-2">
                      hapus
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          onClick={() => {
            setLines((ls) => [...ls, blank(nextKey)]);
            setNextKey((k) => k + 1);
          }}
          className="mt-1 text-sm text-green-700 hover:underline"
        >
          + Tambah baris
        </button>

        <div className="mt-4 ml-auto w-72 space-y-2 text-sm">
          <p className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">USD {money(subtotal)}</span>
          </p>
          <label className="flex items-center justify-between gap-2">
            <span>Freight (CFR / CIF)</span>
            <input name="freight" inputMode="decimal" value={freight} onChange={(e) => setFreight(e.target.value)} className={`${cell} w-28 text-right`} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Insurance (CIF)</span>
            <input name="insurance" inputMode="decimal" value={insurance} onChange={(e) => setInsurance(e.target.value)} className={`${cell} w-28 text-right`} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>Discount</span>
            <input name="discount" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className={`${cell} w-28 text-right`} />
          </label>
          <p className="flex justify-between border-t border-gray-200 pt-2 font-bold">
            <span>Total</span>
            <span className="tabular-nums">USD {money(total)}</span>
          </p>
        </div>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <label className="block">
          <span className={label}>Notes (printed, English)</span>
          <textarea name="notes" rows={3} maxLength={1000} defaultValue={deal.notes ?? ""} className={field} />
        </label>
      </section>

      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm disabled:opacity-60">
        Simpan penawaran ekspor
      </SubmitButton>
    </ActionForm>
  );
}
