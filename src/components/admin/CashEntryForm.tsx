"use client";

import CashReceiptTable from "@/components/admin/CashReceiptTable";
import { useActionState, useState } from "react";
import { addCashEntry, type CashEntryState } from "@/actions/cash";
import { STAFF_BACKDATE_DAYS, STOCK_KIND, TRADE_CATEGORY, categoriesFor, type CashType } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import { COMMON_UNITS, formatQty } from "@/lib/materials";
import { addDays } from "@/lib/period";
import SubmitButton from "@/components/admin/SubmitButton";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * One compact card: direction (Uang Keluar preselected) → category chips → amount (or qty × price)
 * → date / account / note on one row. Employees get no owner-only categories and may backdate only a few days.
 * `today` comes from the server (WIB) so the date buttons don't depend on the device clock.
 */
type FormState = (NonNullable<CashEntryState> & { saved: number }) | null;

export type TradeProduct = { name: string; price: number };

/** Small step number in front of each part of the form, so it reads top to bottom. */
const Step = ({ n }: { n: number }) => (
  <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-green-700 text-[10px] font-bold text-white align-[1px]">
    {n}
  </span>
);

type Example = { label: string; type: CashType; category: string; amount?: number; item?: string; qty?: number; unit?: string; price?: number };
/** Common entries: one click fills the form, the person checks and saves. */
const EXAMPLES: Example[] = [
  { label: "Beli bawang merah 10 kg @ Rp 20.000", type: "out", category: "Bahan baku", item: "Bawang merah", qty: 10, unit: "kg", price: 20000 },
  { label: "Beli 200 toples @ Rp 1.500", type: "out", category: "Kemasan", item: "Toples 250 gr", qty: 200, unit: "pcs", price: 1500 },
  { label: "Upah harian Rp 300.000", type: "out", category: "Gaji / upah", amount: 300000 },
  { label: "Bayar kurir Rp 25.000", type: "out", category: "Ongkir", amount: 25000 },
  { label: "Token listrik Rp 100.000", type: "out", category: "Listrik / gas / air", amount: 100000 },
  { label: "Owner menambah modal Rp 5.000.000", type: "in", category: "Modal / saldo awal", amount: 5000000 },
];

/** Stock items a purchase can be added to (Bahan baku / Kemasan). */
export type StockOption = { id: string; name: string; kind: string; unit: string };


export default function CashEntryForm({
  isAdmin,
  today,
  materials = [],
  accounts = [],
  defaultAccountId,
  vendors = [],
  tradeProducts = [],
}: {
  isAdmin: boolean;
  today: string;
  materials?: StockOption[];
  /** Kas / bank accounts to pick from (none = the book is not split by account yet). */
  accounts?: { id: string; name: string }[];
  defaultAccountId?: string;
  /** Vendors used before, suggested while typing. */
  vendors?: string[];
  /** Products a Barang dagangan purchase can restock (name + selling price). */
  tradeProducts?: TradeProduct[];
}) {
  // `saved` counts successful saves; used as the fields' key so the form clears after each one.
  const [state, action] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await addCashEntry(prev, formData);
    if (!result) return prev;
    return { ...result, saved: (prev?.saved ?? 0) + (result.ok ? 1 : 0) };
  }, null);
  const formKey = state?.saved ?? 0;
  // A vendor receipt often has several items: the table (like a cash book) is the default.
  const [mode, setMode] = useState<"nota" | "biasa">("nota");
  const tab = (m: "nota" | "biasa") =>
    `rounded-md px-4 py-1.5 text-sm font-semibold ${mode === m ? "bg-white text-green-800 shadow-sm" : "text-gray-600 hover:text-gray-900"}`;

  return (
    <div className="mb-8">
      <div className="mb-3 inline-flex rounded-lg bg-gray-100 p-1" role="tablist" aria-label="Cara mencatat">
        <button type="button" role="tab" aria-selected={mode === "nota"} onClick={() => setMode("nota")} className={tab("nota")}>
          Nota pembelian (tabel)
        </button>
        <button type="button" role="tab" aria-selected={mode === "biasa"} onClick={() => setMode("biasa")} className={tab("biasa")}>
          Catatan biasa
        </button>
      </div>
      {mode === "nota" ? (
        <CashReceiptTable
          isAdmin={isAdmin}
          today={today}
          materials={materials}
          accounts={accounts}
          defaultAccountId={defaultAccountId}
          vendors={vendors}
          tradeProducts={tradeProducts}
        />
      ) : (
      <>
      {state && (
        <p
          role="status"
          className={`mb-3 rounded-lg px-4 py-3 text-sm font-medium ${
            state.ok ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {state.ok ? "✓ " : "⚠ "}
          {state.message}
        </p>
      )}
      <EntryFields
        key={formKey}
        action={action}
        isAdmin={isAdmin}
        today={today}
        materials={materials}
        accounts={accounts}
        defaultAccountId={defaultAccountId}
        vendors={vendors}
        tradeProducts={tradeProducts}
      />
      </>
      )}
    </div>
  );
}

function EntryFields({
  action,
  isAdmin,
  today,
  materials,
  accounts,
  defaultAccountId,
  vendors,
  tradeProducts,
}: {
  action: (formData: FormData) => void;
  isAdmin: boolean;
  today: string;
  materials: StockOption[];
  accounts: { id: string; name: string }[];
  defaultAccountId?: string;
  vendors: string[];
  tradeProducts: TradeProduct[];
}) {
  // Uang keluar is by far the most common entry, so it is preselected.
  const [type, setType] = useState<CashType>("out");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [byUnit, setByUnit] = useState(false);
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [item, setItem] = useState("");
  const [date, setDate] = useState(today);
  const categories = categoriesFor(isAdmin)[type];
  const hint = categories.find((c) => c.name === category)?.hint;
  const digits = amount.replace(/\D/g, "");
  const yesterday = addDays(today, -1);
  const defaultAccount =
    defaultAccountId && accounts.some((a) => a.id === defaultAccountId) ? defaultAccountId : accounts[0]?.id;

  const stockKind = type === "out" ? STOCK_KIND[category] : undefined;
  const stockOptions = stockKind ? materials.filter((m) => m.kind === stockKind) : [];
  // Typed name of something already in stock: its unit is fixed. A new name becomes a new material.
  const material = stockOptions.find((m) => m.name.toLowerCase() === item.trim().toLowerCase());
  // Barang dagangan: restocks a product (matched by name); a new name needs a selling price.
  const trade = type === "out" && category === TRADE_CATEGORY;
  const tradeProduct = trade ? tradeProducts.find((p) => p.name.toLowerCase() === item.trim().toLowerCase()) : undefined;
  const [sellPrice, setSellPrice] = useState("");
  const sellDigits = sellPrice.replace(/\D/g, "");
  const priceDigits = unitPrice.replace(/\D/g, "");
  const qtyNum = Number(qty.replace(",", "."));
  const unitTotal = qtyNum > 0 && priceDigits ? Math.round(qtyNum * Number(priceDigits)) : 0;
  const out = type === "out";

  const pickType = (t: CashType) => {
    setType(t);
    setCategory("");
    setByUnit(false);
  };
  const pickCategory = (name: string) => {
    setCategory(name);
    setItem("");
    const toStock = type === "out" && (name in STOCK_KIND || name === TRADE_CATEGORY);
    setByUnit(toStock);
    // Pre-fill the usual unit so a new item does not stop on an empty Satuan field.
    if (toStock) setUnit(STOCK_KIND[name] === "bahan_baku" ? "kg" : "pcs");
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm border transition ${
      active ? "bg-green-700 text-white border-green-700" : "border-gray-300 text-gray-700 hover:border-green-700"
    }`;
  const label = "block text-xs font-medium text-gray-500 mb-1";

  return (
    <form action={action} className="bg-white rounded-xl border border-gray-200 p-4 space-y-4">
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="category" value={category} />

      <details className="rounded-lg bg-gray-50 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium text-green-700">Cara mengisi &amp; contoh</summary>
        <p className="mt-2 text-xs text-gray-600">
          Isi dari atas ke bawah mengikuti nomor 1–7, lalu Simpan. Klik salah satu contoh di bawah untuk mengisi form otomatis,
          cek angkanya, pilih akun dan vendor, lalu Simpan.
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {EXAMPLES.filter((e) => categoriesFor(isAdmin)[e.type].some((c) => c.name === e.category)).map((e) => (
            <button
              key={e.label}
              type="button"
              onClick={() => {
                setType(e.type);
                setCategory(e.category);
                setByUnit(Boolean(e.qty));
                setItem(e.item ?? "");
                setQty(e.qty ? String(e.qty) : "");
                setUnit(e.unit ?? "");
                setUnitPrice(e.price ? String(e.price) : "");
                setAmount(e.amount ? String(e.amount) : "");
              }}
              className="rounded-full border border-gray-300 bg-white px-3 py-1 text-xs text-gray-700 hover:border-green-700"
            >
              {e.label}
            </button>
          ))}
        </div>
      </details>

      <p className={label}>
        <Step n={1} />
        Uang keluar atau uang masuk?
      </p>
      <div className="inline-flex rounded-lg border border-gray-300 p-0.5 text-sm font-semibold">
        <button
          type="button"
          onClick={() => pickType("out")}
          aria-pressed={out}
          className={`rounded-md px-4 py-1.5 ${out ? "bg-red-600 text-white" : "text-gray-600"}`}
        >
          Uang Keluar
        </button>
        <button
          type="button"
          onClick={() => pickType("in")}
          aria-pressed={!out}
          className={`rounded-md px-4 py-1.5 ${!out ? "bg-green-700 text-white" : "text-gray-600"}`}
        >
          Uang Masuk
        </button>
      </div>

      <div>
        <p className={label}>
          <Step n={2} />
          Untuk apa?
        </p>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button key={c.name} type="button" onClick={() => pickCategory(c.name)} aria-pressed={category === c.name} className={chip(category === c.name)}>
              {c.name}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-gray-500">
          {hint ? `Contoh: ${hint}` : !out ? "Pesanan yang sudah Lunas tercatat otomatis, tidak perlu dicatat di sini." : "Pilih untuk apa uangnya."}
        </p>
      </div>

      {byUnit ? (
        <div className="space-y-2">
          <input type="hidden" name="byUnit" value="1" />
          <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,14rem)_6rem_6rem_minmax(0,11rem)] gap-2 items-end">
            <label className="col-span-2 sm:col-span-1">
              <span className={label}>
                <Step n={3} />
                {trade ? "Nama barang (masuk stok produk)" : stockKind ? "Nama barang (masuk stok)" : "Nama barang"}
              </span>
              <input
                name="item"
                list="cash-items"
                required={Boolean(stockKind) || trade}
                maxLength={60}
                autoComplete="off"
                value={item}
                onChange={(e) => setItem(e.target.value)}
                placeholder={trade ? "mis. Air minum 600 ml" : stockKind === "kemasan" ? "mis. Pouch 250 g" : "mis. Bawang merah"}
                className={field}
              />
              <datalist id="cash-items">
                {trade
                  ? tradeProducts.map((p) => <option key={p.name} value={p.name} />)
                  : stockOptions.map((m) => <option key={m.id} value={m.name} />)}
              </datalist>
            </label>
            <label>
              <span className={label}>Jumlah</span>
              <input
                name="quantity"
                type="number"
                step={trade ? 1 : "any"}
                min="0"
                inputMode={trade ? "numeric" : "decimal"}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="50"
                className={field}
              />
            </label>
            <label>
              <span className={label}>Satuan</span>
              <input
                name="unit"
                list="cash-units"
                required
                maxLength={20}
                value={trade ? "pcs" : material ? material.unit : unit}
                readOnly={Boolean(material) || trade}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="kg"
                className={`${field} ${material || trade ? "bg-gray-50" : ""}`}
              />
              <datalist id="cash-units">
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </label>
            <label className="col-span-2 sm:col-span-1">
              <span className={label}>{trade ? "Harga beli per pcs" : `Harga per ${material?.unit || unit || "satuan"}`}</span>
              <RupiahInput name="unitPrice" value={priceDigits} onChange={setUnitPrice} />
            </label>
          </div>
          <p className="text-sm text-gray-700">
            Total <strong className={out ? "text-red-700" : "text-green-700"}>{formatIDR(unitTotal)}</strong>
            {unitTotal > 0 && (
              <span className="text-gray-500">
                {" "}
                ({formatQty(qtyNum)} {material?.unit || unit} × {formatIDR(Number(priceDigits))})
              </span>
            )}
            {!trade && (
              <button type="button" onClick={() => setByUnit(false)} className="ml-3 text-xs text-green-700 underline">
                isi total saja
              </button>
            )}
          </p>
          {stockKind && !isAdmin && item.trim() && !material && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              &quot;{item.trim()}&quot; belum ada di daftar stok. Pilih dari saran, atau minta admin mencatat pembelian pertamanya.
            </p>
          )}
          {trade && item.trim() && (
            <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
              {tradeProduct ? (
                <p>
                  Harga jual sekarang <strong>{formatIDR(tradeProduct.price)}</strong>
                  {priceDigits && (
                    <span className={tradeProduct.price > Number(priceDigits) ? "text-green-700" : "text-red-600"}>
                      {" "}
                      · untung {formatIDR(tradeProduct.price - Number(priceDigits))}/pcs
                    </span>
                  )}
                  . HPP ikut diperbarui ke harga beli ini.
                </p>
              ) : !isAdmin ? (
                <p className="text-amber-700">Barang ini belum ada di daftar produk. Pilih dari saran, atau minta admin mencatat pembelian pertamanya.</p>
              ) : (
                <label className="flex flex-wrap items-center gap-2">
                  <span>Barang baru, jadi produk di POS. Harga jual per pcs:</span>
                  <span className="w-40">
                    <RupiahInput name="sellPrice" value={sellDigits} onChange={setSellPrice} />
                  </span>
                  {sellDigits && priceDigits && (
                    <span className={Number(sellDigits) > Number(priceDigits) ? "text-green-700" : "text-red-600"}>
                      untung {formatIDR(Number(sellDigits) - Number(priceDigits))}/pcs
                    </span>
                  )}
                </label>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-end gap-3">
          <label className="w-full max-w-[14rem]">
            <span className={label}>
              <Step n={3} />
              Jumlah uang
            </span>
            <RupiahInput name="amount" value={digits} onChange={setAmount} />
          </label>
          <button type="button" onClick={() => setByUnit(true)} className="pb-2 text-xs text-green-700 underline whitespace-nowrap">
            hitung per kg / pcs
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-[auto_minmax(0,11rem)_minmax(0,12rem)_minmax(0,1fr)] gap-3 items-end">
        <div>
          <span className={label}>
            <Step n={4} />
            Tanggal
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setDate(today)} className={chip(date === today)}>
              Hari ini
            </button>
            <button type="button" onClick={() => setDate(yesterday)} className={chip(date === yesterday)}>
              Kemarin
            </button>
            <input
              type="date"
              name="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              max={today}
              min={isAdmin ? undefined : addDays(today, -STAFF_BACKDATE_DAYS)}
              required
              className="border border-gray-300 rounded-lg px-2 py-1 text-sm"
              aria-label="Tanggal"
            />
          </div>
        </div>
        {accounts.length === 0 ? (
          <div>
            <span className={label}>
              <Step n={5} />
              {out ? "Dibayar dari" : "Masuk ke"}
            </span>
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Kas & bank belum dipisah.{" "}
              {isAdmin ? (
                <a href="/admin/cash/akun" className="underline">
                  Tambah akun
                </a>
              ) : (
                "Minta admin menambah akun"
              )}
            </p>
          </div>
        ) : (
          <label>
            <span className={label}>
              <Step n={5} />
              {out ? "Dibayar dari" : "Masuk ke"}
            </span>
            <select name="accountId" defaultValue={defaultAccount} className={field}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {out && (
          <label>
            <span className={label}>
              <Step n={6} />
              Vendor / beli dari{category in STOCK_KIND || trade ? "" : " (opsional)"}
            </span>
            <input name="vendor" list="cash-vendors" required={category in STOCK_KIND || trade} maxLength={100} autoComplete="off" placeholder="mis. Pak Slamet, Toko Makmur" className={field} />
            <datalist id="cash-vendors">
              {vendors.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </label>
        )}
        <label>
          <span className={label}>
            <Step n={7} />
            Keterangan (opsional)
          </span>
          <input
            type="text"
            name="note"
            maxLength={300}
            placeholder={hint ? `mis. ${hint.split(",")[0]}` : "keterangan singkat"}
            className={field}
          />
        </label>
      </div>

      <SubmitButton className="w-full sm:w-auto bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2 text-sm transition disabled:opacity-60">
        Simpan
      </SubmitButton>
    </form>
  );
}

/** Rupiah amount with thousands separators while typing; the server strips non-digits. */
function RupiahInput({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-green-500">
      <span className="bg-gray-50 px-2.5 py-2 text-sm text-gray-500 border-r border-gray-300 select-none">Rp</span>
      <input
        name={name}
        inputMode="numeric"
        autoComplete="off"
        required
        value={value ? Number(value).toLocaleString("id-ID") : ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0"
        className="flex-1 min-w-0 px-3 py-2 text-sm focus:outline-none"
      />
    </div>
  );
}
