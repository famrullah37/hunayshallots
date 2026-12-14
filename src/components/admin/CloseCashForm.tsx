"use client";

import { useActionState, useState } from "react";
import { closeCashDay, type CloseState } from "@/actions/closing";

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const digits = (s: string) => Number(s.replace(/\D/g, "")) || 0;
const input = "w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500";

/** Count the drawer and see the difference live before closing. */
export default function CloseCashForm({ date, cashSales }: { date: string; cashSales: number }) {
  const [state, action, pending] = useActionState<CloseState, FormData>(closeCashDay, null);
  const [opening, setOpening] = useState("");
  const [expenses, setExpenses] = useState("");
  const [counted, setCounted] = useState("");

  const expected = digits(opening) + cashSales - digits(expenses);
  const diff = counted.trim() === "" ? null : digits(counted) - expected;

  if (state?.ok) {
    return <p className="rounded-lg bg-green-50 border border-green-200 p-4 text-green-800 font-semibold">{state.message}</p>;
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="date" value={date} />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Modal laci awal</label>
          <input name="openingCash" inputMode="numeric" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" className={input} />
          <p className="text-xs text-gray-400 mt-1">Uang kembalian saat buka toko</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Diambil dari laci</label>
          <input name="drawerExpenses" inputMode="numeric" value={expenses} onChange={(e) => setExpenses(e.target.value)} placeholder="0" className={input} />
          <p className="text-xs text-gray-400 mt-1">Biasanya 0: uang laci tidak dipakai untuk belanja, semua pembayaran lewat Pengeluaran oleh Keuangan</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Uang dihitung di laci *</label>
          <input name="countedCash" inputMode="numeric" required value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="hitung semua uang tunai" className={input} />
        </div>
      </div>

      <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 text-sm space-y-1">
        <div className="flex justify-between"><span className="text-gray-500">Modal awal</span><span>{rupiah(digits(opening))}</span></div>
        <div className="flex justify-between"><span className="text-gray-500">+ Penjualan tunai</span><span>{rupiah(cashSales)}</span></div>
        <div className="flex justify-between"><span className="text-gray-500">− Diambil dari laci</span><span>{rupiah(digits(expenses))}</span></div>
        <div className="flex justify-between font-semibold border-t border-gray-200 pt-1"><span>Seharusnya di laci</span><span>{rupiah(expected)}</span></div>
        {diff !== null && (
          <div className={`flex justify-between font-bold text-base ${diff === 0 ? "text-green-700" : "text-red-600"}`}>
            <span>{diff === 0 ? "Cocok ✓" : diff > 0 ? "Selisih lebih" : "Selisih kurang"}</span>
            <span>{rupiah(Math.abs(diff))}</span>
          </div>
        )}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Catatan <span className="text-gray-400 font-normal">(opsional, misal alasan selisih)</span>
        </label>
        <input name="note" maxLength={300} className={input} />
      </div>

      {state && !state.ok && <p className="text-sm text-red-600">{state.message}</p>}

      <button type="submit" disabled={pending} className="px-6 py-2.5 bg-green-700 text-white rounded-lg font-semibold hover:bg-green-800 transition disabled:opacity-60">
        {pending ? "Menyimpan…" : "Tutup Kasir"}
      </button>
    </form>
  );
}
