"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { PAYMENT_METHODS, marketplaceStatusesFor } from "@/lib/status";

// Disabled while saving: a double click would otherwise submit the order twice.
function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="px-5 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition disabled:opacity-60"
    >
      {pending ? "Menyimpan…" : "Simpan Pesanan"}
    </button>
  );
}

type ProductOption = { id: string; nameId: string; price: number; resellerPrice: number | null; stock: number };
type Row = { key: number; productId: string; quantity: number; price: number };

const input =
  "w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500";

export default function MarketplaceOrderForm({
  products,
  action,
  feeRates,
}: {
  products: ProductOption[];
  action: (formData: FormData) => Promise<void>;
  /** Usual marketplace fee in percent, to pre-fill "Potongan marketplace". */
  feeRates: { tiktok: number; shopee: number };
}) {
  const [channel, setChannel] = useState("");
  const isPos = channel === "pos";
  // Instagram and reseller orders: no marketplace fee, paid by transfer / cash.
  const isIg = channel === "instagram" || channel === "reseller";
  // Sold directly: number optional, payment method recorded, no marketplace fee.
  const isDirect = isPos || isIg;
  // null = follow the percentage; a number = typed by hand (e.g. copied from the seller app).
  const [feeTyped, setFeeTyped] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([{ key: 0, productId: "", quantity: 1, price: 0 }]);
  const update = (key: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const total = rows.reduce((sum, r) => sum + r.price * r.quantity, 0);
  const rate = channel === "tiktok" ? feeRates.tiktok : channel === "shopee" ? feeRates.shopee : 0;
  const fee = feeTyped ?? Math.round((total * rate) / 100);
  // Reseller / B2B orders start at the reseller price (when one is set), other channels at the normal price.
  const priceFor = (p: ProductOption | undefined, ch: string) => (p ? (ch === "reseller" ? (p.resellerPrice ?? p.price) : p.price) : 0);

  return (
    <form action={action} className="bg-white rounded-xl border border-gray-200 p-6 space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Kanal</label>
          <select
            name="channel"
            required
            value={channel}
            onChange={(e) => {
              const next = e.target.value;
              // Lines still at the old channel's price follow the new channel; typed prices stay.
              setRows((rs) =>
                rs.map((r) => {
                  const p = products.find((x) => x.id === r.productId);
                  return p && r.price === priceFor(p, channel) ? { ...r, price: priceFor(p, next) } : r;
                }),
              );
              setChannel(next);
              setFeeTyped(null);
            }}
            className={input}
          >
            <option value="" disabled>Pilih…</option>
            <option value="tiktok">TikTok Shop</option>
            <option value="shopee">Shopee</option>
            <option value="instagram">Instagram (DM)</option>
            <option value="reseller">Reseller / B2B</option>
            <option value="pos">Penjualan Langsung (POS)</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {isDirect ? (
              <>
                No. Nota <span className="text-gray-400 font-normal">(opsional)</span>
              </>
            ) : (
              "No. Pesanan Marketplace"
            )}
          </label>
          <input
            name="externalId"
            required={!isDirect}
            maxLength={80}
            placeholder={isDirect ? "kosong = dibuat otomatis" : undefined}
            className={input}
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Status</label>
          {/* key: re-mount so the default follows the channel — POS sales are usually done on the spot */}
          <select key={isPos ? "pos" : "mp"} name="status" defaultValue={isPos ? "selesai" : "diproses"} className={input}>
            {marketplaceStatusesFor(channel).map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${isDirect ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nama Pembeli <span className="text-gray-400 font-normal">(opsional)</span>
          </label>
          <input
            name="customerName"
            maxLength={120}
            autoComplete="off"
            placeholder={isIg ? "nama / @username IG" : undefined}
            className={input}
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            No. HP <span className="text-gray-400 font-normal">(opsional)</span>
          </label>
          <input
            name="customerPhone"
            type="tel"
            inputMode="tel"
            maxLength={30}
            autoComplete="off"
            placeholder="08…"
            className={input}
          />
        </div>
        {isDirect && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Metode Bayar</label>
            <select key={channel} name="paymentMethod" defaultValue={isIg ? "transfer" : "tunai"} className={input}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Alamat Pengiriman <span className="text-gray-400 font-normal">(opsional)</span>
        </label>
        <textarea
          name="address"
          rows={2}
          maxLength={1000}
          placeholder={
            isPos ? "kosongkan jika barang diambil langsung" : isIg ? "alamat kirim dari chat Instagram" : "alamat dari aplikasi marketplace"
          }
          className={input}
        />
      </div>

      <div>
        <p className="text-sm font-medium text-gray-700 mb-2">Produk</p>
        <div className="space-y-2">
          {rows.map((r) => {
            const product = products.find((p) => p.id === r.productId);
            return (
              <div key={r.key} className="grid grid-cols-12 gap-2 items-center">
                <select
                  name="productId"
                  required
                  value={r.productId}
                  onChange={(e) => {
                    const p = products.find((x) => x.id === e.target.value);
                    update(r.key, { productId: e.target.value, price: priceFor(p, channel) });
                  }}
                  className={`${input} col-span-12 md:col-span-6`}
                >
                  <option value="" disabled>Pilih produk…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.nameId} (stok {p.stock})</option>
                  ))}
                </select>
                <input
                  name="quantity"
                  type="number"
                  min={1}
                  required
                  value={r.quantity}
                  onChange={(e) => update(r.key, { quantity: Number(e.target.value) })}
                  className={`${input} col-span-4 md:col-span-2`}
                  aria-label="Jumlah"
                />
                <input
                  name="price"
                  type="number"
                  min={0}
                  required
                  value={r.price}
                  onChange={(e) => update(r.key, { price: Number(e.target.value) })}
                  className={`${input} col-span-6 md:col-span-3`}
                  aria-label="Harga satuan (IDR)"
                />
                <button
                  type="button"
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  disabled={rows.length === 1}
                  className="col-span-2 md:col-span-1 text-red-600 text-sm disabled:opacity-30"
                  aria-label="Hapus baris"
                >
                  ✕
                </button>
                {product && r.quantity > product.stock && (
                  <p className="col-span-12 text-xs text-amber-700">
                    Stok tercatat {product.stock}, kurang dari jumlah pesanan. Pesanan tetap tersimpan; update stok setelahnya.
                  </p>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setRows((rs) => [...rs, { key: Date.now(), productId: "", quantity: 1, price: 0 }])}
          className="mt-2 text-sm text-green-700 font-semibold"
        >
          + Tambah produk
        </button>
        <p className="mt-3 text-sm text-gray-700">
          Total: <span className="font-semibold">Rp {total.toLocaleString("id-ID")}</span>
        </p>
      </div>

      {channel && !isDirect && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Potongan marketplace (Rp){" "}
            <span className="text-gray-400 font-normal">
              — biaya admin, layanan, dll. {rate > 0 && feeTyped === null ? `(otomatis ${rate.toLocaleString("id-ID")}%)` : ""}
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              name="platformFee"
              type="number"
              min={0}
              value={fee}
              onChange={(e) => setFeeTyped(e.target.value === "" ? 0 : Number(e.target.value))}
              className={`${input} md:w-48`}
            />
            <span className="text-sm text-gray-700">
              Diterima bersih: <span className="font-semibold">Rp {Math.max(total - fee, 0).toLocaleString("id-ID")}</span>
            </span>
            {feeTyped !== null && rate > 0 && (
              <button type="button" onClick={() => setFeeTyped(null)} className="text-xs text-green-700 font-semibold">
                pakai {rate.toLocaleString("id-ID")}% lagi
              </button>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Lihat angka pastinya di rincian pesanan aplikasi seller. Bisa diubah nanti di menu Pesanan jika belum tahu.
          </p>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Catatan <span className="text-gray-400 font-normal">(opsional)</span>
        </label>
        <textarea name="notes" rows={2} maxLength={1000} className={input} />
      </div>

      <SubmitButton />
    </form>
  );
}
