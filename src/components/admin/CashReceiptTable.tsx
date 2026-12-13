"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addCashRows } from "@/actions/cash";
import { STOCK_KIND, TRADE_CATEGORY, categoriesFor, termDays, type CashType } from "@/lib/cash";
import { addDays } from "@/lib/period";
import { formatIDR } from "@/lib/currency";
import type { StockOption, TradeProduct, VendorOption } from "@/components/admin/CashEntryForm";

const cell = "w-full border border-gray-300 rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";

/** custom = the admin is typing a new bahan / kemasan name instead of picking one. */
type Row = { key: number; category: string; item: string; qty: string; unit: string; price: string; custom?: boolean; error?: string };

const num = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;
const digits = (v: string) => v.replace(/\D/g, "");
const isGoodsCategory = (type: CashType, category: string) => type === "out" && (category in STOCK_KIND || category === TRADE_CATEGORY);
const unitFor = (category: string) => (STOCK_KIND[category] === "bahan_baku" ? "kg" : STOCK_KIND[category] || category === TRADE_CATEGORY ? "pcs" : "");
const blank = (key: number, category: string): Row => ({ key, category, item: "", qty: "", unit: unitFor(category), price: "" });

/**
 * One tab of the cash book entry (Pengeluaran or Pemasukan): date, account, vendor / sender and
 * receipt number once, then a row per line. Goods rows (Bahan baku, Kemasan, Barang dagangan,
 * money out only) are quantity × price and add to stock; other rows are a total. Each row is
 * saved as its own cash entry through the same checks as before.
 */
export default function CashReceiptTable({
  type,
  isAdmin,
  finance,
  today,
  materials,
  accounts,
  defaultAccountId,
  vendors,
  tradeProducts,
}: {
  /** "out" = Pengeluaran tab, "in" = Pemasukan tab. */
  type: CashType;
  isAdmin: boolean;
  finance: boolean;
  today: string;
  materials: StockOption[];
  /** cash = a tunai account: the only kind money out may be recorded from (banks go via Pengajuan). */
  accounts: { id: string; name: string; cash?: boolean }[];
  defaultAccountId?: string;
  vendors: VendorOption[];
  tradeProducts: TradeProduct[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(today);
  const [vendor, setVendor] = useState("");
  // Money out leaves a cash account only: a bank / e-wallet payment is a transfer the director approves.
  const choices = type === "out" ? accounts.filter((a) => a.cash) : accounts;
  const [accountId, setAccountId] = useState(
    defaultAccountId && choices.some((a) => a.id === defaultAccountId) ? defaultAccountId : (choices[0]?.id ?? ""),
  );
  const [receiptNo, setReceiptNo] = useState("");
  // Pengeluaran bought on credit: no account is paid from; due date from the vendor's terms.
  const [tempo, setTempo] = useState(type === "out" && accounts.length > 0 && choices.length === 0);
  // Paid by bank transfer: saved as a debt and filed to the director as a transfer request at once.
  const [transfer, setTransfer] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [newVendor, setNewVendor] = useState(false);
  const cats = categoriesFor(finance)[type];
  const firstCategory = cats[0]?.name ?? "";
  const out = type === "out";
  const picked = out && !newVendor ? vendors.find((v) => v.name === vendor) : undefined;
  const [rows, setRows] = useState<Row[]>([blank(1, firstCategory), blank(2, firstCategory), blank(3, firstCategory)]);
  const [nextKey, setNextKey] = useState(4);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const isGoods = (r: Row) => isGoodsCategory(type, r.category);
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, error: undefined } : r)));
  const filled = rows.filter((r) => r.item.trim() || num(r.qty) || num(r.price));
  // Goods rows are always quantity × price; other rows only when a quantity is typed.
  const perUnit = (r: Row) => isGoods(r) || num(r.qty) > 0;
  const lineTotal = (r: Row) => Math.round((perUnit(r) ? num(r.qty || "1") : 1) * num(r.price));
  const total = filled.reduce((t, r) => t + lineTotal(r), 0);
  const needsVendor = filled.some(isGoods) || (out && tempo);
  const vendorDays = termDays(picked?.paymentTerms) ?? 14;
  // The due date follows the receipt date and the vendor's terms until it is changed by hand.
  const due = dueDate || addDays(date, vendorDays);

  const options = (r: Row) =>
    r.category === TRADE_CATEGORY
      ? tradeProducts.map((p) => p.name)
      : out && STOCK_KIND[r.category]
        ? materials.filter((m) => m.kind === STOCK_KIND[r.category]).map((m) => m.name)
        : [];

  const save = () => {
    setMessage(null);
    if (filled.length === 0) return setMessage({ ok: false, text: "Isi minimal satu baris." });
    if (needsVendor && !vendor.trim())
      return setMessage({
        ok: false,
        text: transfer ? "Transfer bank: pilih vendornya (rekeningnya diambil dari Data Vendor)." : tempo ? "Pembelian tempo: pilih vendornya." : "Ada pembelian barang: isi vendornya (beli dari siapa / toko apa).",
      });
    const viaTransfer = out && tempo && transfer;
    if (viaTransfer && picked && !picked.bankAccount)
      return setMessage({ ok: false, text: `${picked.name} tidak punya rekening (vendor tunai). Pilih kas tunai / Tempo, atau lengkapi rekeningnya di Data vendor.` });
    const tempoDue = viaTransfer ? date : out && tempo ? due : undefined;
    const sent = filled;
    const ref = receiptNo.trim() ? `Nota ${receiptNo.trim()}` : "";
    start(async () => {
      const { results, request } = await addCashRows(
        sent.map((r) =>
          perUnit(r)
            ? {
                date,
                type,
                category: r.category,
                item: r.item,
                quantity: String(num(r.qty || "1")),
                unit: r.unit || "pcs",
                unitPrice: digits(r.price),
                accountId,
                vendor,
                note: ref,
                byUnit: true,
                dueDate: tempoDue,
              }
            : {
                date,
                type,
                category: r.category,
                amount: digits(r.price),
                accountId,
                vendor,
                note: [r.item.trim(), ref].filter(Boolean).join(" · "),
                byUnit: false,
                dueDate: tempoDue,
              },
        ),
        viaTransfer,
      );
      const failed = sent.filter((_, i) => !results.at(i)?.ok);
      const saved = sent.length - failed.length;
      // Saved rows leave the table; refused rows stay with the reason.
      setRows((rs) => {
        const left = rs
          .filter((r) => !sent.includes(r) || failed.includes(r))
          .map((r) => {
            const i = sent.indexOf(r);
            return i >= 0 ? { ...r, error: results.at(i)?.message } : r;
          })
          .filter((r) => r.error || r.item.trim() || num(r.qty) || num(r.price));
        return left.length ? left : [blank(nextKey, firstCategory), blank(nextKey + 1, firstCategory), blank(nextKey + 2, firstCategory)];
      });
      setNextKey((k) => k + 3);
      if (request) {
        // Transfer: the request is what matters next; a vendor without bank details is told here.
        setMessage({
          ok: request.ok && failed.length === 0,
          text: `${saved} baris dicatat (stok bertambah, kas belum berkurang). ${request.ok ? `🏦 ${request.message} Saldo bank berkurang setelah Direktur menandai sudah ditransfer.` : request.message}${failed.length ? ` ${failed.length} baris belum tersimpan: lihat keterangan merah, lalu ajukan sisanya dari Keuangan → Hutang.` : ""}`,
        });
        if (failed.length === 0) {
          setReceiptNo("");
          setVendor("");
          setNewVendor(false);
        }
      } else if (failed.length === 0) {
        setReceiptNo("");
        setVendor("");
        setNewVendor(false);
        setDueDate("");
        setMessage({
          ok: true,
          text: tempoDue
            ? `${saved} baris dicatat sebagai hutang (jatuh tempo ${tempoDue}). Stok bertambah, kas belum berkurang; bayar di Keuangan → Hutang.`
            : `${saved} baris ${out ? "pengeluaran" : "pemasukan"} tersimpan.`,
        });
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

      <details className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-green-700">Cara mengisi</summary>
        <ul className="mt-2 list-disc pl-5 space-y-1 text-xs text-gray-600">
          {out ? (
            <>
              <li>Satu nota = satu vendor: isi tanggal, akun, vendor dan no. nota sekali di atas, lalu satu baris per barang / biaya.</li>
              <li>Belum dibayar (tempo)? Pilih &quot;⏳ Tempo&quot; di Dibayar dari: stok tetap bertambah, kas belum berkurang, dan nota masuk ke Keuangan → Hutang sampai dibayar.</li>
              <li>Dibayar transfer bank? Pilih &quot;🏦 Transfer bank&quot;: nota dicatat sebagai hutang dan otomatis diajukan ke Direktur. Saldo bank berkurang setelah Direktur menandai sudah ditransfer.</li>
              <li>Bahan baku, Kemasan, Barang dagangan: isi nama barang, jumlah, harga per satuan. Stok langsung bertambah.</li>
              <li>Biaya lain (gaji, ongkir, listrik): isi keterangan dan jumlah uang di kolom Harga / jumlah. Jumlah dan Satuan boleh diisi (mis. 3 paket × 10.000).</li>
            </>
          ) : (
            <>
              <li>Uang yang diterima di luar pesanan: modal, pinjaman cair, penjualan yang tidak lewat menu Pesanan.</li>
              <li>Penjualan per satuan: isi Jumlah, Satuan dan Harga per satuan (mis. 10 kg × 35.000). Tanpa Jumlah, kolom Harga = total uang.</li>
              <li>Penjualan dari pesanan dan POS tercatat otomatis, tidak perlu diisi di sini.</li>
            </>
          )}
        </ul>
      </details>

      <div className="grid gap-3 sm:grid-cols-4">
        <label>
          <span className={label}>Tanggal</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={cell} />
        </label>
        <label>
          <span className={label}>{out ? "Dibayar dari" : "Masuk ke"}</span>
          {accounts.length ? (
            <>
              <select
                value={out && tempo ? (transfer ? "__transfer" : "__tempo") : accountId}
                onChange={(e) => {
                  if (e.target.value === "__tempo" || e.target.value === "__transfer") {
                    setTempo(true);
                    setTransfer(e.target.value === "__transfer");
                  } else {
                    setTempo(false);
                    setTransfer(false);
                    setAccountId(e.target.value);
                  }
                }}
                className={cell}
              >
                {choices.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
                {out && <option value="__tempo">⏳ Tempo (bayar nanti)</option>}
                {out && <option value="__transfer">🏦 Transfer bank (diajukan ke Direktur)</option>}
              </select>
              {out && tempo && transfer && (
                <span className="mt-1 block text-xs text-blue-700">
                  Dicatat sebagai hutang, lalu otomatis diajukan ke Direktur ke rekening vendor (Data Vendor). Biaya tanpa vendor (gaji, listrik):{" "}
                  <Link href="/admin/pengajuan" className="underline">
                    ajukan di Pengajuan
                  </Link>
                  .
                </span>
              )}
              {out && tempo && !transfer && (
                <span className="mt-1 flex items-center gap-1 text-xs text-gray-600">
                  Jatuh tempo
                  <input
                    type="date"
                    value={due}
                    min={date}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="border border-gray-300 rounded px-1 py-0.5 text-xs"
                    aria-label="Tanggal jatuh tempo"
                  />
                  <span className="text-gray-400">({termDays(picked?.paymentTerms) ? `tempo vendor ${vendorDays} hari` : "default 14 hari"})</span>
                </span>
              )}
            </>
          ) : (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">Kas &amp; bank belum dipisah</p>
          )}
        </label>
        <label>
          <span className={label}>{out ? `Vendor / beli dari${needsVendor ? "" : " (opsional)"}` : "Diterima dari (opsional)"}</span>
          {out ? (
            <>
              {/* Picked from Data vendor, so the same vendor is never typed twice. The admin can add a new one. */}
              {newVendor ? (
                <span className="flex gap-1">
                  <input
                    autoFocus
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="nama usaha vendor baru"
                    className={cell}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNewVendor(false);
                      setVendor("");
                    }}
                    className="px-2 text-xs text-gray-500 hover:underline"
                  >
                    batal
                  </button>
                </span>
              ) : (
                <select
                  value={vendor}
                  onChange={(e) => {
                    if (e.target.value === "__new") {
                      setNewVendor(true);
                      setVendor("");
                    } else setVendor(e.target.value);
                  }}
                  className={cell}
                >
                  <option value="">— pilih vendor —</option>
                  {vendors.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name}
                      {v.contactPerson ? ` (${v.contactPerson})` : ""}
                    </option>
                  ))}
                </select>
              )}
              {finance && !newVendor && (
                <Link href="/admin/cash/vendor" className="mt-1 block text-xs text-green-700 hover:underline">
                  + Vendor baru (isi di Data vendor, wajib rekening) →
                </Link>
              )}
              {picked && (
                <span className="mt-1 block text-xs text-gray-500">
                  {[
                    picked.paymentTerms,
                    picked.bankAccount && `${picked.bankName ?? "Rek."} ${picked.bankAccount}${picked.bankHolder ? ` a.n. ${picked.bankHolder}` : ""}`,
                    picked.phone,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
              {!finance && vendors.length === 0 && (
                <span className="mt-1 block text-xs text-amber-700">Belum ada vendor. Minta admin menambah di Data vendor.</span>
              )}
            </>
          ) : (
            <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="mis. owner, koperasi" className={cell} />
          )}
        </label>
        <label>
          <span className={label}>{out ? "No. nota (opsional)" : "No. bukti (opsional)"}</span>
          <input value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} placeholder={out ? "mis. 0123" : "mis. bukti transfer"} className={cell} />
        </label>
      </div>

      <datalist id="kas-units">
        {["kg", "gram", "liter", "pcs", "pak", "dus", "karung", "toples", "pouch"].map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[820px]">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-2 py-2 font-medium w-8">#</th>
              <th className="px-2 py-2 font-medium w-40">Kategori</th>
              <th className="px-2 py-2 font-medium">{out ? "Nama barang / keterangan" : "Barang / keterangan"}</th>
              <th className="px-2 py-2 font-medium w-20">Jumlah</th>
              <th className="px-2 py-2 font-medium w-20">Satuan</th>
              <th className="px-2 py-2 font-medium w-36">Harga / jumlah (Rp)</th>
              <th className="px-2 py-2 font-medium w-32 text-right">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r, i) => {
              const goods = isGoods(r);
              const t = lineTotal(r);
              const material = materials.find((m) => m.kind === STOCK_KIND[r.category] && m.name.toLowerCase() === r.item.trim().toLowerCase());
              return (
                <tr key={r.key} className={r.error ? "bg-red-50/60" : ""}>
                  <td className="px-2 py-1.5 text-gray-400">{i + 1}</td>
                  <td className="px-2 py-1.5">
                    <select
                      value={r.category}
                      onChange={(e) => set(r.key, { category: e.target.value, unit: unitFor(e.target.value), item: "", custom: false })}
                      className={cell}
                      aria-label={`Kategori baris ${i + 1}`}
                    >
                      {cats.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5">
                    {goods && !r.custom ? (
                      // Picked from the list, so the name is exactly the product / stock item's name.
                      <select
                        value={r.item}
                        onChange={(e) => {
                          if (e.target.value === "__new") return set(r.key, { custom: true, item: "" });
                          const m = materials.find((x) => x.kind === STOCK_KIND[r.category] && x.name === e.target.value);
                          set(r.key, { item: e.target.value, ...(m ? { unit: m.unit } : {}) });
                        }}
                        className={cell}
                        aria-label={`Barang baris ${i + 1}`}
                      >
                        <option value="">{r.category === TRADE_CATEGORY ? "— pilih produk —" : "— pilih barang —"}</option>
                        {options(r).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                        {isAdmin && r.category !== TRADE_CATEGORY && <option value="__new">+ Barang baru…</option>}
                      </select>
                    ) : (
                      <span className="flex gap-1">
                        <input
                          value={r.item}
                          onChange={(e) => set(r.key, { item: e.target.value })}
                          placeholder={goods ? "nama barang baru" : out ? "keterangan (mis. upah 3 orang)" : "mis. bawang goreng curah, setoran modal"}
                          className={cell}
                          aria-label={`Nama barang atau keterangan baris ${i + 1}`}
                        />
                        {goods && (
                          <button type="button" onClick={() => set(r.key, { custom: false, item: "" })} className="px-1 text-xs text-gray-500 hover:underline">
                            batal
                          </button>
                        )}
                      </span>
                    )}
                    {goods && r.category === TRADE_CATEGORY && options(r).length === 0 && (
                      <p className="mt-1 text-xs text-amber-700">Belum ada produk. Admin menambahkannya di Pengaturan → Produk.</p>
                    )}
                    {r.error && <p className="mt-1 text-xs text-red-600">{r.error}</p>}
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      inputMode="decimal"
                      value={r.qty}
                      onChange={(e) => set(r.key, { qty: e.target.value })}
                      placeholder={goods ? "1" : "opsional"}
                      className={cell}
                      aria-label={`Jumlah baris ${i + 1}`}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      list="kas-units"
                      value={material ? material.unit : r.category === TRADE_CATEGORY ? "pcs" : r.unit}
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
                      placeholder={perUnit(r) ? "harga / satuan" : "jumlah uang"}
                      className={cell}
                      aria-label={`Harga atau jumlah baris ${i + 1}`}
                    />
                  </td>
                  <td className={`px-2 py-1.5 text-right font-semibold whitespace-nowrap ${out ? "text-red-700" : "text-green-700"}`}>
                    {t ? formatIDR(t) : "—"}
                  </td>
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
                    const last = rows.at(-1);
                    setRows((rs) => [...rs, blank(nextKey, last?.category ?? firstCategory)]);
                    setNextKey((k) => k + 1);
                  }}
                  className="text-sm font-semibold text-green-700 hover:underline"
                >
                  + Tambah baris
                </button>
              </td>
              <td colSpan={2} className={`px-2 py-2 text-right font-bold whitespace-nowrap ${out ? "text-red-700" : "text-green-700"}`}>
                Total {formatIDR(total)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <button
        type="button"
        onClick={save}
        disabled={pending}
        className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2 text-sm transition disabled:opacity-60"
      >
        {pending ? "Menyimpan…" : `Simpan ${out ? "pengeluaran" : "pemasukan"} (${filled.length} baris)`}
      </button>
    </div>
  );
}
