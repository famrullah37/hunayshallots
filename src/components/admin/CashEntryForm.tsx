"use client";

import { useActionState, useState } from "react";
import { addCashEntry, type CashEntryState } from "@/actions/cash";
import { STAFF_BACKDATE_DAYS, categoriesFor, type CashType } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import { COMMON_UNITS, formatQty } from "@/lib/materials";
import { addDays } from "@/lib/period";
import SubmitButton from "@/components/admin/SubmitButton";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Step by step: direction → category (with examples) → amount (shown in Rupiah while typing)
 * → date → note. Employees get no owner-only categories and may backdate only a few days.
 * `today` comes from the server (WIB) so the date buttons don't depend on the device clock.
 */
type FormState = (NonNullable<CashEntryState> & { saved: number }) | null;

/** Stock items a purchase can be added to (Bahan baku / Kemasan). */
export type StockOption = { id: string; name: string; kind: string; unit: string };

// Purchases in these categories can add to the matching stock, and default to "per satuan".
const STOCK_KIND: Record<string, string> = { "Bahan baku": "bahan_baku", Kemasan: "kemasan" };

export default function CashEntryForm({
  isAdmin,
  today,
  materials = [],
  accounts = [],
  defaultAccountId,
}: {
  isAdmin: boolean;
  today: string;
  materials?: StockOption[];
  /** Kas / bank accounts to pick from (none = the book is not split by account yet). */
  accounts?: { id: string; name: string }[];
  defaultAccountId?: string;
}) {
  // `saved` counts successful saves; used as the fields' key so the form clears after each one.
  const [state, action] = useActionState<FormState, FormData>(async (prev, formData) => {
    const result = await addCashEntry(prev, formData);
    if (!result) return prev;
    return { ...result, saved: (prev?.saved ?? 0) + (result.ok ? 1 : 0) };
  }, null);
  const formKey = state?.saved ?? 0;

  return (
    <div className="mb-8">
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
      />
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
}: {
  action: (formData: FormData) => void;
  isAdmin: boolean;
  today: string;
  materials: StockOption[];
  accounts: { id: string; name: string }[];
  defaultAccountId?: string;
}) {
  const [type, setType] = useState<CashType | "">("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [byUnit, setByUnit] = useState(false);
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [unitPrice, setUnitPrice] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [date, setDate] = useState(today);
  const categories = type ? categoriesFor(isAdmin)[type] : [];
  const hint = categories.find((c) => c.name === category)?.hint;
  const digits = amount.replace(/\D/g, "");
  const yesterday = addDays(today, -1);

  const stockKind = type === "out" ? STOCK_KIND[category] : undefined;
  const stockOptions = stockKind ? materials.filter((m) => m.kind === stockKind) : [];
  const material = stockOptions.find((m) => m.id === materialId);
  const priceDigits = unitPrice.replace(/\D/g, "");
  const qtyNum = Number(qty.replace(",", "."));
  const unitTotal = qtyNum > 0 && priceDigits ? Math.round(qtyNum * Number(priceDigits)) : 0;

  const pickType = (t: CashType) => {
    setType(t);
    setCategory("");
  };
  const pickCategory = (name: string) => {
    setCategory(name);
    setMaterialId("");
    setByUnit(type === "out" && name in STOCK_KIND);
  };
  const quick = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-xs font-semibold border ${active ? "bg-green-700 text-white border-green-700" : "border-gray-300 text-gray-600 hover:border-green-700"}`;

  return (
    <form action={action} className="bg-white rounded-xl border border-gray-200 p-5 space-y-5">
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="category" value={category} />

      <Step n={1} title="Uang keluar atau uang masuk?">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => pickType("out")}
            aria-pressed={type === "out"}
            className={`rounded-xl border-2 p-4 text-left transition ${type === "out" ? "border-red-500 bg-red-50" : "border-gray-200 hover:border-red-300"}`}
          >
            <span className="block text-lg font-bold text-red-700">💸 Uang Keluar</span>
            <span className="text-xs text-gray-500">belanja, bayar gaji, ongkir, dll.</span>
          </button>
          <button
            type="button"
            onClick={() => pickType("in")}
            aria-pressed={type === "in"}
            className={`rounded-xl border-2 p-4 text-left transition ${type === "in" ? "border-green-600 bg-green-50" : "border-gray-200 hover:border-green-300"}`}
          >
            <span className="block text-lg font-bold text-green-700">💰 Uang Masuk</span>
            <span className="text-xs text-gray-500">di luar pesanan (pesanan Lunas tercatat otomatis)</span>
          </button>
        </div>
      </Step>

      {type && (
        <Step n={2} title="Untuk apa?">
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => pickCategory(c.name)}
                aria-pressed={category === c.name}
                className={`rounded-full px-3 py-1.5 text-sm border transition ${
                  category === c.name ? "bg-green-700 text-white border-green-700" : "border-gray-300 text-gray-700 hover:border-green-700"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
          {hint && <p className="mt-2 text-xs text-gray-500">Contoh: {hint}</p>}
        </Step>
      )}

      {category && (
        <>
          <Step n={3} title="Berapa jumlahnya?">
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => setByUnit(false)} className={quick(!byUnit)}>
                Total langsung
              </button>
              <button type="button" onClick={() => setByUnit(true)} className={quick(byUnit)}>
                Hitung per satuan (kg, pcs, …)
              </button>
            </div>
            {byUnit ? (
              <div className="space-y-3">
                <input type="hidden" name="byUnit" value="1" />
                <input type="hidden" name="materialId" value={material?.id ?? ""} />
                {stockOptions.length > 0 && (
                  <label className="block max-w-md">
                    <span className="block text-xs text-gray-500 mb-1">Barang apa? (stok otomatis bertambah)</span>
                    <select
                      value={materialId}
                      onChange={(e) => {
                        setMaterialId(e.target.value);
                        const m = stockOptions.find((o) => o.id === e.target.value);
                        if (m) setUnit(m.unit);
                      }}
                      className={field}
                    >
                      <option value="">— tidak menambah stok —</option>
                      {stockOptions.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.unit})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-[8rem_8rem_1fr] gap-3 max-w-xl">
                  <label>
                    <span className="block text-xs text-gray-500 mb-1">Jumlah</span>
                    <input
                      name="quantity"
                      type="number"
                      step="any"
                      min="0"
                      inputMode="decimal"
                      required
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      placeholder="mis. 50"
                      className={field}
                    />
                  </label>
                  <label>
                    <span className="block text-xs text-gray-500 mb-1">Satuan</span>
                    <input
                      name="unit"
                      list="cash-units"
                      required
                      maxLength={20}
                      value={material ? material.unit : unit}
                      readOnly={Boolean(material)}
                      onChange={(e) => setUnit(e.target.value)}
                      placeholder="kg"
                      className={`${field} ${material ? "bg-gray-50" : ""}`}
                    />
                    <datalist id="cash-units">
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </label>
                  <label className="col-span-2 sm:col-span-1">
                    <span className="block text-xs text-gray-500 mb-1">Harga per {material?.unit || unit || "satuan"}</span>
                    <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-green-500">
                      <span className="bg-gray-50 px-3 py-2 text-sm text-gray-500 border-r border-gray-300 select-none">Rp</span>
                      <input
                        name="unitPrice"
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        value={priceDigits ? Number(priceDigits).toLocaleString("id-ID") : ""}
                        onChange={(e) => setUnitPrice(e.target.value)}
                        placeholder="0"
                        className="flex-1 min-w-0 px-3 py-2 text-sm focus:outline-none"
                      />
                    </div>
                  </label>
                </div>
                <p className="text-sm text-gray-700">
                  Total:{" "}
                  <strong className={type === "out" ? "text-red-700" : "text-green-700"}>{formatIDR(unitTotal)}</strong>
                  {unitTotal > 0 && (
                    <span className="text-gray-500">
                      {" "}
                      = {formatQty(qtyNum)} {material?.unit || unit} × {formatIDR(Number(priceDigits))}
                    </span>
                  )}
                </p>
              </div>
            ) : (
            <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-green-500 max-w-xs">
              <span className="bg-gray-50 px-3 py-2 text-sm text-gray-500 border-r border-gray-300 select-none">Rp</span>
              <input
                name="amount"
                inputMode="numeric"
                autoComplete="off"
                required
                value={digits ? Number(digits).toLocaleString("id-ID") : ""}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="flex-1 px-3 py-2 text-sm focus:outline-none"
                aria-label="Jumlah dalam Rupiah"
              />
            </div>
            )}
            {!byUnit && digits && <p className="mt-1 text-xs text-gray-500">{formatIDR(Number(digits))}</p>}
          </Step>

          <Step n={4} title="Kapan?">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setDate(today)} className={quick(date === today)}>
                Hari ini
              </button>
              <button type="button" onClick={() => setDate(yesterday)} className={quick(date === yesterday)}>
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
                className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm"
                aria-label="Tanggal"
              />
            </div>
          </Step>

          {accounts.length > 0 && (
            <Step n={5} title={type === "out" ? "Dibayar pakai uang dari mana?" : "Uangnya masuk ke mana?"}>
              <div className="flex flex-wrap gap-2">
                {accounts.map((a) => (
                  <label key={a.id} className="cursor-pointer">
                    <input
                      type="radio"
                      name="accountId"
                      value={a.id}
                      defaultChecked={a.id === (defaultAccountId && accounts.some((x) => x.id === defaultAccountId) ? defaultAccountId : accounts[0].id)}
                      className="peer sr-only"
                    />
                    <span className="block rounded-full px-3 py-1.5 text-sm border border-gray-300 text-gray-700 peer-checked:bg-green-700 peer-checked:text-white peer-checked:border-green-700 peer-focus-visible:ring-2 peer-focus-visible:ring-green-500">
                      {a.name}
                    </span>
                  </label>
                ))}
              </div>
            </Step>
          )}

          <Step n={accounts.length > 0 ? 6 : 5} title="Keterangan (opsional)">
            <input
              type="text"
              name="note"
              maxLength={300}
              placeholder={hint ? `mis. ${hint.split(",")[0]}` : "keterangan singkat"}
              className={field}
            />
          </Step>

          <SubmitButton className="w-full sm:w-auto bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60">
            Simpan Catatan
          </SubmitButton>
        </>
      )}
    </form>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-gray-800">
        <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-green-700 text-xs text-white">{n}</span>
        {title}
      </p>
      {children}
    </div>
  );
}
