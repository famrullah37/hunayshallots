"use client";

import { useMemo, useState, useTransition } from "react";
import Image from "next/image";
import { createPosSale, type PosReceipt } from "@/actions/marketplace";
import { PAYMENT_METHODS } from "@/lib/status";
import { PrinterPanel, usePrinter, type Printer } from "@/components/admin/PosPrinter";
import QrImage from "@/components/admin/QrImage";
import { toDynamicQris } from "@/lib/accounts";
import { checkVoucher } from "@/actions/vouchers";
import { voucherDiscount, type VoucherRule } from "@/lib/voucher";

type Product = { id: string; name: string; price: number; stock: number; imageUrl: string | null; category: string };
type Line = { productId: string; name: string; price: number; quantity: number };
type Customer = { name: string; phone: string; orders: number };

const digits = (s: string) => s.replace(/\D/g, "").replace(/^0/, "62");

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const CATEGORY_LABEL: Record<string, string> = {
  "bawang-merah": "Bawang Merah",
  "bawang-putih": "Bawang Putih",
  sambal: "Sambal",
};

/** Next round amounts a buyer is likely to hand over, above the total. */
function cashSuggestions(total: number) {
  if (total <= 0) return [];
  const steps = [5_000, 10_000, 20_000, 50_000, 100_000];
  const set = new Set<number>();
  for (const s of steps) {
    const v = Math.ceil(total / s) * s;
    if (v > total) set.add(v);
  }
  return [...set].sort((a, b) => a - b).slice(0, 4);
}

export default function PosScreen({
  products,
  customers = [],
  qris = null,
  canEditPrice = false,
}: {
  products: Product[];
  customers?: Customer[];
  /** Static QRIS of the QRIS account; turned into a dynamic one with the total. */
  qris?: { payload: string; merchant: string } | null;
  /** Kasir sells at the list price; other roles may change a price (discount). */
  canEditPrice?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [lines, setLines] = useState<Line[]>([]);
  const [payment, setPayment] = useState("tunai");
  const [cash, setCash] = useState<number | null>(null);
  const [buyerFocus, setBuyerFocus] = useState(false);
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<PosReceipt | null>(null);
  const [voucherInput, setVoucherInput] = useState("");
  const [voucher, setVoucher] = useState<{ rule: VoucherRule; label: string } | null>(null);
  const [voucherError, setVoucherError] = useState("");
  const [checking, startChecking] = useTransition();
  const [pending, startTransition] = useTransition();
  const printer = usePrinter();

  const categories = useMemo(() => [...new Set(products.map((p) => p.category))], [products]);
  const shown = products.filter(
    (p) => (category === "all" || p.category === category) && p.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  // Preview only: the server checks the voucher again and computes the real discount.
  const discount = voucher ? voucherDiscount(voucher.rule, subtotal) : 0;
  const total = subtotal - discount;
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const change = payment === "tunai" && cash !== null ? cash - total : null;
  const cashShort = change !== null && change < 0;

  // Out-of-stock items cannot be sold: the cart never holds more than is in stock.
  const add = (p: Product) => {
    const inCart = lines.find((l) => l.productId === p.id)?.quantity ?? 0;
    if (inCart >= p.stock) {
      setError(p.stock <= 0 ? `${p.name} stoknya habis.` : `Stok ${p.name} hanya ${p.stock}.`);
      return;
    }
    setError("");
    setLines((ls) => {
      const found = ls.find((l) => l.productId === p.id);
      if (found) return ls.map((l) => (l.productId === p.id ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { productId: p.id, name: p.name, price: p.price, quantity: 1 }];
    });
  };
  const setQty = (id: string, wanted: number) => {
    const stock = products.find((p) => p.id === id)?.stock ?? 0;
    const quantity = Math.min(Math.max(0, Math.round(wanted) || 0), Math.max(stock, 0));
    if (wanted > stock) setError(`Stok hanya ${Math.max(stock, 0)}.`);
    setLines((ls) => (quantity <= 0 ? ls.filter((l) => l.productId !== id) : ls.map((l) => (l.productId === id ? { ...l, quantity } : l))));
  };
  const setPrice = (id: string, price: number) =>
    setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, price: Math.max(0, price) } : l)));

  const reset = () => {
    setLines([]);
    setCash(null);
    setPayment("tunai");
    setBuyerName("");
    setBuyerPhone("");
    setError("");
    setReceipt(null);
    setVoucher(null);
    setVoucherInput("");
    setVoucherError("");
  };

  const applyVoucher = () => {
    const code = voucherInput.trim();
    if (!code || checking) return;
    setVoucherError("");
    startChecking(async () => {
      const res = await checkVoucher(code, subtotal);
      if (res.ok) {
        setVoucher({ rule: res.rule, label: res.label });
        setVoucherInput(res.rule.code);
      } else {
        setVoucher(null);
        setVoucherError(res.error);
      }
    });
  };

  const pay = () => {
    if (lines.length === 0 || cashShort || pending || (voucher && discount === 0)) return;
    setError("");
    startTransition(async () => {
      const res = await createPosSale({
        items: lines.map(({ productId, quantity, price }) => ({ productId, quantity, price })),
        paymentMethod: payment,
        cashReceived: payment === "tunai" && cash !== null ? cash : undefined,
        customerName: buyerName,
        customerPhone: buyerPhone,
        voucherCode: voucher?.rule.code,
      });
      if (res.ok) {
        setReceipt(res.receipt);
        if (printer.auto && printer.name) printer.print(res.receipt);
      } else setError(res.error);
    });
  };

  const stockOf = (id: string) => products.find((p) => p.id === id)?.stock ?? 0;
  const qrisCode = payment === "qris" && qris && total > 0 ? toDynamicQris(qris.payload, total) : null;

  // Earlier buyers matching what is typed in the name or phone box (at least 2 characters).
  const nameQ = buyerName.trim().toLowerCase();
  const phoneQ = digits(buyerPhone);
  const suggestions =
    buyerFocus && (nameQ.length >= 2 || phoneQ.length >= 3)
      ? customers
          .filter(
            (c) =>
              (nameQ.length >= 2 && c.name.toLowerCase().includes(nameQ)) || (phoneQ.length >= 3 && digits(c.phone).includes(phoneQ)),
          )
          .filter((c) => !(c.name === buyerName && c.phone === buyerPhone))
          .slice(0, 5)
      : [];

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6 print:hidden">
        {/* Products */}
        <section>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari produk…"
              className="flex-1 min-w-48 border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            {["all", ...categories].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-3 py-1.5 rounded-full text-sm ${category === c ? "bg-green-700 text-white" : "bg-white border border-gray-200 text-gray-700"}`}
              >
                {c === "all" ? "Semua" : (CATEGORY_LABEL[c] ?? c)}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="text-gray-500">Produk tidak ditemukan.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {shown.map((p) => {
                const inCart = lines.find((l) => l.productId === p.id)?.quantity ?? 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => add(p)}
                    disabled={p.stock <= 0}
                    className={`relative text-left bg-white rounded-xl border p-2 transition hover:shadow-md active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-none ${inCart ? "border-green-600 ring-2 ring-green-600/30" : "border-gray-200"}`}
                  >
                    <div className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 mb-2">
                      {p.imageUrl ? (
                        <Image src={p.imageUrl} alt={p.name} fill sizes="200px" className="object-cover" />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-3xl">📦</div>
                      )}
                    </div>
                    <p className="text-sm font-medium text-gray-900 leading-tight line-clamp-2">{p.name}</p>
                    <p className="text-sm font-bold text-green-700 mt-1">{rupiah(p.price)}</p>
                    <p className={`text-xs ${p.stock - inCart <= 0 ? "text-red-600 font-semibold" : "text-gray-400"}`}>{p.stock <= 0 ? "Stok habis" : `Stok ${p.stock}`}</p>
                    {inCart > 0 && (
                      <span className="absolute top-3 right-3 min-w-7 h-7 px-2 rounded-full bg-green-700 text-white text-sm font-bold flex items-center justify-center">
                        {inCart}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Cart */}
        <aside className="bg-white rounded-xl border border-gray-200 p-4 lg:sticky lg:top-4 self-start">
          <div className="mb-3 pb-3 border-b border-gray-100">
            <PrinterPanel printer={printer} />
          </div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-gray-900">Keranjang {count > 0 && <span className="text-gray-400 font-normal">({count})</span>}</h2>
            {lines.length > 0 && (
              <button type="button" onClick={() => setLines([])} className="text-xs text-red-600">
                Kosongkan
              </button>
            )}
          </div>

          {lines.length === 0 ? (
            <p className="text-sm text-gray-400 py-8 text-center">Klik produk untuk menambahkan.</p>
          ) : (
            <ul className="divide-y divide-gray-100 mb-3 max-h-[40vh] overflow-y-auto">
              {lines.map((l) => (
                <li key={l.productId} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-gray-900">{l.name}</p>
                    <p className="text-sm font-semibold whitespace-nowrap">{rupiah(l.price * l.quantity)}</p>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    {canEditPrice ? (
                      <label className="flex items-center gap-1 text-xs text-gray-500">
                        @Rp
                        <input
                          type="number"
                          min={0}
                          value={l.price}
                          onChange={(e) => setPrice(l.productId, Number(e.target.value))}
                          className="w-24 border border-gray-200 rounded px-1.5 py-0.5 text-xs"
                          aria-label={`Harga ${l.name}`}
                        />
                      </label>
                    ) : (
                      <span className="text-xs text-gray-500">@ {rupiah(l.price)}</span>
                    )}
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => setQty(l.productId, l.quantity - 1)} className="w-8 h-8 rounded-lg border border-gray-300 text-lg leading-none" aria-label="Kurangi">
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        value={l.quantity}
                        onChange={(e) => setQty(l.productId, Number(e.target.value))}
                        className="w-12 h-8 border border-gray-300 rounded-lg text-center text-sm"
                        aria-label={`Jumlah ${l.name}`}
                      />
                      <button type="button" onClick={() => setQty(l.productId, l.quantity + 1)} className="w-8 h-8 rounded-lg border border-gray-300 text-lg leading-none" aria-label="Tambah">
                        +
                      </button>
                    </div>
                  </div>
                  {l.quantity >= stockOf(l.productId) && (
                    <p className="text-xs text-gray-500 mt-1">Maksimal {stockOf(l.productId)} (sisa stok).</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {lines.length > 0 && (
            <div className="border-t border-gray-200 pt-3 mb-2">
              {voucher ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm">
                  <span>
                    🎟️ <strong>{voucher.rule.code}</strong> <span className="text-gray-600">· {voucher.label}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setVoucher(null);
                      setVoucherError("");
                    }}
                    className="text-xs text-gray-500 hover:text-red-600"
                  >
                    Hapus
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={voucherInput}
                    onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyVoucher();
                      }
                    }}
                    maxLength={20}
                    placeholder="Kode voucher"
                    autoComplete="off"
                    className="flex-1 min-w-0 border border-gray-300 rounded-lg px-2 py-1.5 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-green-500"
                    aria-label="Kode voucher"
                  />
                  <button
                    type="button"
                    onClick={applyVoucher}
                    disabled={!voucherInput.trim() || checking}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 disabled:opacity-50"
                  >
                    {checking ? "…" : "Pakai"}
                  </button>
                </div>
              )}
              {voucherError && <p className="mt-1 text-xs text-red-600">{voucherError}</p>}
              {voucher && discount === 0 && (
                <p className="mt-1 text-xs text-amber-700">
                  Belanja belum mencapai minimal Rp {voucher.rule.minPurchase.toLocaleString("id-ID")}: voucher belum memotong.
                </p>
              )}
            </div>
          )}

          {discount > 0 && (
            <div className="space-y-0.5 text-sm text-gray-600 mb-1">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{rupiah(subtotal)}</span>
              </div>
              <div className="flex justify-between text-amber-700">
                <span>Voucher {voucher?.rule.code}</span>
                <span>−{rupiah(discount)}</span>
              </div>
            </div>
          )}
          <div className={`flex items-center justify-between pt-3 mb-4 ${discount > 0 || lines.length > 0 ? "" : "border-t border-gray-200"}`}>
            <span className="text-gray-600">Total</span>
            <span className="text-2xl font-bold text-gray-900">{rupiah(total)}</span>
          </div>

          <p className="text-sm font-medium text-gray-700 mb-1">Cara bayar</p>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {PAYMENT_METHODS.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setPayment(m.value)}
                className={`py-2 rounded-lg text-sm font-semibold border ${payment === m.value ? "bg-green-700 text-white border-green-700" : "bg-white text-gray-700 border-gray-300"}`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {payment === "tunai" && total > 0 && (
            <div className="mb-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">Uang diterima</label>
              <input
                type="number"
                min={0}
                value={cash ?? ""}
                onChange={(e) => setCash(e.target.value === "" ? null : Number(e.target.value))}
                placeholder="kosong = uang pas"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                <button type="button" onClick={() => setCash(total)} className="px-2.5 py-1 rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">
                  Uang pas
                </button>
                {cashSuggestions(total).map((v) => (
                  <button key={v} type="button" onClick={() => setCash(v)} className="px-2.5 py-1 rounded-lg bg-gray-100 text-xs font-semibold text-gray-700">
                    {rupiah(v)}
                  </button>
                ))}
              </div>
              {change !== null && (
                <p className={`mt-2 text-sm ${cashShort ? "text-red-600" : "text-gray-700"}`}>
                  {cashShort ? `Kurang ${rupiah(-change)}` : <>Kembalian: <span className="text-lg font-bold text-green-700">{rupiah(change)}</span></>}
                </p>
              )}
            </div>
          )}

          {payment === "qris" && total > 0 && (
            <div className="mb-3 rounded-xl border border-purple-200 bg-purple-50 p-3 text-center">
              {qrisCode ? (
                <>
                  <p className="text-xs text-purple-800 mb-2">Minta pembeli scan — nominal sudah terisi</p>
                  <QrImage text={qrisCode} size={220} className="mx-auto rounded-lg bg-white p-1" />
                  <p className="mt-2 text-sm font-semibold text-gray-900">{qris!.merchant}</p>
                  <p className="text-2xl font-bold text-purple-800">{rupiah(total)}</p>
                  <p className="text-xs text-gray-500 mt-1">Tekan Bayar setelah pembayaran masuk di aplikasi bank / merchant.</p>
                </>
              ) : (
                <p className="text-sm text-purple-800">
                  QRIS belum diatur. Admin bisa menambahkannya di Keuangan → Kas → Kelola akun.
                </p>
              )}
            </div>
          )}

          <div
            className="relative mb-3"
            onFocus={() => setBuyerFocus(true)}
            onBlur={(e) => {
              // Keep the list open while moving between the two boxes or onto a suggestion.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setBuyerFocus(false);
            }}
          >
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm font-medium text-gray-700">
                Pelanggan <span className="font-normal text-gray-400">(opsional)</span>
              </p>
              {(buyerName || buyerPhone) && (
                <button
                  type="button"
                  onClick={() => {
                    setBuyerName("");
                    setBuyerPhone("");
                  }}
                  className="text-xs text-gray-500 hover:text-red-600"
                >
                  Hapus
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                maxLength={120}
                placeholder="Nama pembeli"
                autoComplete="off"
                className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                aria-label="Nama pembeli"
              />
              <input
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                maxLength={30}
                type="tel"
                inputMode="tel"
                placeholder="No. HP (08…)"
                autoComplete="off"
                className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                aria-label="No. HP pembeli"
              />
            </div>
            {suggestions.length > 0 && (
              <ul className="absolute left-0 right-0 z-10 mt-1 rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
                <li className="px-3 py-1 text-[11px] text-gray-400 bg-gray-50">Pelanggan lama — klik untuk memilih</li>
                {suggestions.map((c) => (
                  <li key={c.phone}>
                    <button
                      type="button"
                      // Keep focus in the input: on iOS Safari a tap would otherwise close the list first.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setBuyerName(c.name);
                        setBuyerPhone(c.phone);
                        setBuyerFocus(false);
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-green-50"
                    >
                      <span className="font-medium text-gray-900">{c.name || "(tanpa nama)"}</span>
                      <span className="text-gray-500"> · {c.phone}</span>
                      <span className="text-xs text-gray-400"> · {c.orders}× belanja</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

          <button
            type="button"
            onClick={pay}
            disabled={lines.length === 0 || cashShort || pending || Boolean(voucher && discount === 0)}
            className="w-full py-3 rounded-xl bg-green-700 text-white text-lg font-bold hover:bg-green-800 transition disabled:opacity-50"
          >
            {pending ? "Menyimpan…" : lines.length === 0 ? "Bayar" : `Bayar ${rupiah(total)}`}
          </button>
        </aside>
      </div>

      {receipt && <ReceiptDialog receipt={receipt} onNew={reset} printer={printer} />}
    </>
  );
}

function ReceiptDialog({ receipt: r, onNew, printer }: { receipt: PosReceipt; onNew: () => void; printer: Printer }) {
  const method = PAYMENT_METHODS.find((m) => m.value === r.paymentMethod)?.label ?? r.paymentMethod;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:block">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5 print:shadow-none print:rounded-none print:max-w-none print:p-0">
        <p className="text-center text-green-700 font-semibold mb-3 print:hidden">✓ Transaksi tersimpan</p>

        {/* Receipt: also what gets printed (58/80 mm thermal printers print this narrow block). */}
        {/* Browser printing: no page margins, receipt as wide as the paper's printable area. */}
        <style>{`@media print { @page { margin: 0; } .pos-receipt { width: ${printer.paper === 80 ? "72mm" : "48mm"}; } }`}</style>
        <div className="pos-receipt font-mono text-xs text-gray-900 border border-dashed border-gray-300 rounded-lg p-3 print:border-0 print:p-0">
          <p className="text-center font-bold text-sm">HUNAY</p>
          <p className="text-center">Bawang Goreng</p>
          <p className="text-center mb-2">{new Date(r.date).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</p>
          <p>No: {r.receiptNo}</p>
          <p>Kasir: {r.cashier}</p>
          {r.customerName && <p>Pembeli: {r.customerName}</p>}
          <div className="border-t border-dashed border-gray-400 my-2" />
          {r.items.map((i, idx) => (
            <div key={idx} className="mb-1">
              <p>{i.name}</p>
              <div className="flex justify-between">
                <span>
                  {i.quantity} x {i.price.toLocaleString("id-ID")}
                </span>
                <span>{(i.price * i.quantity).toLocaleString("id-ID")}</span>
              </div>
            </div>
          ))}
          <div className="border-t border-dashed border-gray-400 my-2" />
          {r.voucher && (
            <>
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{rupiah(r.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Voucher {r.voucher.code}</span>
                <span>-{rupiah(r.voucher.discount)}</span>
              </div>
            </>
          )}
          <div className="flex justify-between font-bold">
            <span>TOTAL</span>
            <span>{rupiah(r.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>{method}</span>
            <span>{rupiah(r.cashReceived ?? r.total)}</span>
          </div>
          {r.change !== null && (
            <div className="flex justify-between">
              <span>Kembali</span>
              <span>{rupiah(r.change)}</span>
            </div>
          )}
          <p className="text-center mt-3">Terima kasih 🙏</p>
          <p className="text-center">bawanghunay.com</p>
        </div>

        {printer.error && <p className="mt-3 text-sm text-red-600 print:hidden">{printer.error}</p>}
        <div className="grid grid-cols-2 gap-2 mt-4 print:hidden">
          {printer.supported ? (
            <button
              type="button"
              onClick={() => printer.print(r)}
              disabled={printer.busy}
              className="py-2.5 rounded-lg border border-gray-300 font-semibold text-gray-700 disabled:opacity-60"
            >
              {printer.busy ? "Mencetak…" : "🖨️ Cetak Bluetooth"}
            </button>
          ) : (
            <button type="button" onClick={() => window.print()} className="py-2.5 rounded-lg border border-gray-300 font-semibold text-gray-700">
              🖨️ Cetak struk
            </button>
          )}
          <button type="button" onClick={onNew} autoFocus className="py-2.5 rounded-lg bg-green-700 text-white font-semibold">
            Transaksi baru
          </button>
        </div>
        {printer.supported && (
          <button type="button" onClick={() => window.print()} className="mt-2 w-full text-xs text-gray-500 hover:text-gray-700 print:hidden">
            Cetak lewat browser (printer USB / RawBT)
          </button>
        )}
      </div>
    </div>
  );
}
