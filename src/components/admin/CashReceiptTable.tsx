"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addCashRows } from "@/actions/cash";
import { STOCK_KIND, TRADE_CATEGORY, categoriesFor } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import type { StockOption, TradeProduct } from "@/components/admin/CashEntryForm";

const cell = "w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";

type Row = { key: number; category: string; item: string; qty: string; unit: string; price: string; error?: string };

const num = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;
const digits = (v: string) => v.replace(/\D/g, "");
const blank = (key: number, category = "Bahan baku"): Row => ({ key, category, item: "", qty: "", unit: STOCK_KIND[category] === "bahan_baku" ? "kg" : "pcs", price: "" });

/**
 * One vendor receipt (nota) with several items, entered like a spreadsheet: the date, vendor,
 * account and receipt number once, then a row per item. Each row is saved as its own cash entry
 * (stock goes up for Bahan baku / Kemasan / Barang dagangan) with the same checks as the form.
 */
export default function CashReceiptTable({
  isAdmin,
  today,
  materials,
  accounts,
  defaultAccountId,
  vendors,
  tradeProducts,
}: {
  isAdmin: boolean;
  today: string;
  materials: StockOption[];
  accounts: { id: string; name: string }[];
  defaultAccountId?: string;
  vendors: string[];
  tradeProducts: TradeProduct[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(today);
  const [vendor, setVendor] = useState("");
  const [accountId, setAccountId] = useState(
    defaultAccountId && accounts.some((a) => a.id === defaultAccountId) ? defaultAccountId : (accounts[0]?.id ?? ""),
  );
  const [receiptNo, setReceiptNo] = useState("");
  const [rows, setRows] = useState<Row[]>([blank(1), blank(2), blank(3)]);
  const [nextKey, setNextKey] = useState(4);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const categories = categoriesFor(isAdmin).out;
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, error: undefined } : r)));
  const filled = rows.filter((r) => r.item.trim() || num(r.qty) || num(r.price));
  const total = filled.reduce((t, r) => t + Math.round(num(r.qty || "1") * num(r.price)), 0);

  const options = (category: string) =>
    category === TRADE_CATEGORY
      ? tradeProducts.map((p) => p.name)
      : STOCK_KIND[category]
        ? materials.filter((m) => m.kind === STOCK_KIND[category]).map((m) => m.name)
        : [];

  const save = () => {
    setMessage(null);
    if (filled.length === 0) return setMessage({ ok: false, text: "Isi minimal satu baris barang." });
    if (!vendor.trim()) return setMessage({ ok: false, text: "Isi vendornya (beli dari siapa / toko apa)." });
    const sent = filled;
    start(async () => {
      const results = await addCashRows(
        sent.map((r) => ({
          date,
          type: "out",
          category: r.category,
          item: r.item,
          quantity: String(num(r.qty || "1")),
          unit: r.unit,
          unitPrice: digits(r.price),
          accountId,
          vendor,
          note: receiptNo.trim() ? `Nota ${receiptNo.trim()}` : "",
        })),
      );
      const failed = sent.filter((_, i) => !results.at(i)?.ok);
      const saved = sent.length - failed.length;
      // Saved rows leave the table; rows that were refused stay with the reason.
      setRows((rs) => {
        const left = rs
          .filter((r) => !sent.includes(r) || failed.includes(r))
          .map((r) => {
            const i = sent.indexOf(r);
            return i >= 0 ? { ...r, error: results.at(i)?.message } : r;
          })
          .filter((r) => r.error || r.item.trim() || num(r.qty) || num(r.price));
        return left.length ? left : [blank(nextKey), blank(nextKey + 1), blank(nextKey + 2)];
      });
      setNextKey((k) => k + 3);
      if (failed.length === 0) {
        setReceiptNo("");
        setMessage({ ok: true, text: `Nota tersimpan: ${saved} barang, total ${formatIDR(total)}.` });
      } else {
        setMessage({ ok: false, text: `${saved} baris tersimpan, ${failed.length} belum: lihat keterangan merah di barisnya.` });
      }
      router.refresh();
    });
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
      {message && (
        <p
          role="status"
          className={`rounded-lg px-4 py-3 text-sm font-medium ${
            message.ok ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {message.ok ? "✓ " : "⚠ "}
          {message.text}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <label>
          <span className={label}>Tanggal nota</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={cell} />
        </label>
        <label>
          <span className={label}>Vendor / beli dari</span>
          <input list="nota-vendors" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="mis. Pak Slamet" className={cell} />
          <datalist id="nota-vendors">
            {vendors.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label>
          <span className={label}>Dibayar dari</span>
          {accounts.length ? (
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={cell}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">Kas &amp; bank belum dipisah</p>
          )}
        </label>
        <label>
          <span className={label}>No. nota (opsional)</span>
          <input value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} placeholder="mis. 0123" className={cell} />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-2 py-2 font-medium w-8">#</th>
              <th className="px-2 py-2 font-medium w-40">Kategori</th>
              <th className="px-2 py-2 font-medium">Nama barang</th>
              <th className="px-2 py-2 font-medium w-24">Jumlah</th>
              <th className="px-2 py-2 font-medium w-24">Satuan</th>
              <th className="px-2 py-2 font-medium w-36">Harga / satuan (Rp)</th>
              <th className="px-2 py-2 font-medium w-32 text-right">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r, i) => {
              const lineTotal = Math.round(num(r.qty || "1") * num(r.price));
              const material = materials.find((m) => m.kind === STOCK_KIND[r.category] && m.name.toLowerCase() === r.item.trim().toLowerCase());
              return (
                <tr key={r.key} className={r.error ? "bg-red-50/60" : ""}>
                  <td className="px-2 py-1.5 text-gray-400">{i + 1}</td>
                  <td className="px-2 py-1.5">
                    <select
                      value={r.category}
                      onChange={(e) => set(r.key, { category: e.target.value, unit: STOCK_KIND[e.target.value] === "bahan_baku" ? "kg" : "pcs" })}
                      className={cell}
                      aria-label={`Kategori baris ${i + 1}`}
                    >
                      {categories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      list={`nota-items-${r.key}`}
                      value={r.item}
                      onChange={(e) => {
                        const m = materials.find((x) => x.kind === STOCK_KIND[r.category] && x.name.toLowerCase() === e.target.value.trim().toLowerCase());
                        set(r.key, { item: e.target.value, ...(m ? { unit: m.unit } : {}) });
                      }}
                      placeholder={STOCK_KIND[r.category] || r.category === TRADE_CATEGORY ? "pilih / ketik barang" : "keterangan"}
                      className={cell}
                      aria-label={`Nama barang baris ${i + 1}`}
                    />
                    <datalist id={`nota-items-${r.key}`}>
                      {options(r.category).map((o) => (
                        <option key={o} value={o} />
                      ))}
                    </datalist>
                    {r.error && <p className="mt-1 text-xs text-red-600">{r.error}</p>}
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      inputMode="decimal"
                      value={r.qty}
                      onChange={(e) => set(r.key, { qty: e.target.value })}
                      placeholder="1"
                      className={cell}
                      aria-label={`Jumlah baris ${i + 1}`}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      value={material ? material.unit : r.unit}
                      readOnly={Boolean(material) || r.category === TRADE_CATEGORY}
                      onChange={(e) => set(r.key, { unit: e.target.value })}
                      className={`${cell} ${material ? "bg-gray-50" : ""}`}
                      aria-label={`Satuan baris ${i + 1}`}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      inputMode="numeric"
                      value={digits(r.price) ? Number(digits(r.price)).toLocaleString("id-ID") : ""}
                      onChange={(e) => set(r.key, { price: e.target.value })}
                      placeholder="0"
                      className={cell}
                      aria-label={`Harga baris ${i + 1}`}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold text-gray-900 whitespace-nowrap">{lineTotal ? formatIDR(lineTotal) : "—"}</td>
                  <td className="px-1 py-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : rs))}
                      className="text-gray-400 hover:text-red-600"
                      aria-label={`Hapus baris ${i + 1}`}
                      title="Hapus baris"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50">
              <td colSpan={6} className="px-2 py-2">
                <button
                  type="button"
                  onClick={() => {
                    setRows((rs) => [...rs, blank(nextKey, rs.at(-1)?.category)]);
                    setNextKey((k) => k + 1);
                  }}
                  className="text-sm font-semibold text-green-700 hover:underline"
                >
                  + Tambah baris
                </button>
              </td>
              <td className="px-2 py-2 text-right font-bold text-red-700 whitespace-nowrap">{formatIDR(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2 text-sm transition disabled:opacity-60"
        >
          {pending ? "Menyimpan…" : `Simpan nota (${filled.length} barang)`}
        </button>
        <p className="text-xs text-gray-500">
          Bahan baku, Kemasan dan Barang dagangan langsung menambah stok. Jumlah kosong dihitung 1.
        </p>
      </div>
    </div>
  );
}
