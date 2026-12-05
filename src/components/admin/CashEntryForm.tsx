"use client";

import { useActionState, useState } from "react";
import { addCashEntry, type CashEntryState } from "@/actions/cash";
import { STAFF_BACKDATE_DAYS, categoriesFor, type CashType } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import { addDays } from "@/lib/period";
import SubmitButton from "@/components/admin/SubmitButton";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Step by step: direction → category (with examples) → amount (shown in Rupiah while typing)
 * → date → note. Employees get no owner-only categories and may backdate only a few days.
 * `today` comes from the server (WIB) so the date buttons don't depend on the device clock.
 */
type FormState = (NonNullable<CashEntryState> & { saved: number }) | null;

export default function CashEntryForm({ isAdmin, today }: { isAdmin: boolean; today: string }) {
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
      <EntryFields key={formKey} action={action} isAdmin={isAdmin} today={today} />
    </div>
  );
}

function EntryFields({
  action,
  isAdmin,
  today,
}: {
  action: (formData: FormData) => void;
  isAdmin: boolean;
  today: string;
}) {
  const [type, setType] = useState<CashType | "">("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const categories = type ? categoriesFor(isAdmin)[type] : [];
  const hint = categories.find((c) => c.name === category)?.hint;
  const digits = amount.replace(/\D/g, "");
  const yesterday = addDays(today, -1);

  const pickType = (t: CashType) => {
    setType(t);
    setCategory("");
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
                onClick={() => setCategory(c.name)}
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
            {digits && <p className="mt-1 text-xs text-gray-500">{formatIDR(Number(digits))}</p>}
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

          <Step n={5} title="Keterangan (opsional)">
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
