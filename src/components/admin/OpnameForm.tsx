"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { saveOpname } from "@/actions/opname";
import { formatQty, roundQty } from "@/lib/materials";

type Row = { id: string; name: string; unit: string; stock: number };

/**
 * Count sheet: one row per item with the system stock and a field for the physical count.
 * The difference shows while typing; empty rows are skipped (not counted this time).
 */
export default function OpnameForm({ scope, rows }: { scope: string; rows: Row[] }) {
  return (
    <ActionForm action={saveOpname.bind(null, scope)} className="space-y-4">
      <Sheet rows={rows} decimals={scope !== "produk"} />
    </ActionForm>
  );
}

function Sheet({ rows, decimals }: { rows: Row[]; decimals: boolean }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const filled = rows.filter((r) => (counts[r.id] ?? "") !== "");
  const off = filled.filter((r) => roundQty(Number(counts[r.id].replace(",", ".")) - r.stock) !== 0);

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Barang</th>
              <th className="px-4 py-3 font-medium text-right">Stok sistem</th>
              <th className="px-4 py-3 font-medium">Hitung fisik</th>
              <th className="px-4 py-3 font-medium text-right">Selisih</th>
              <th className="px-4 py-3 font-medium">Catatan barang</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => {
              const v = counts[r.id] ?? "";
              const diff = v === "" ? null : roundQty(Number(v.replace(",", ".")) - r.stock);
              return (
                <tr key={r.id} className={diff ? "bg-amber-50/60" : ""}>
                  <td className="px-4 py-2 text-gray-900">{r.name}</td>
                  <td className="px-4 py-2 text-right text-gray-600 whitespace-nowrap">
                    {formatQty(r.stock)} {r.unit}
                  </td>
                  <td className="px-4 py-2">
                    <input type="hidden" name="itemId" value={r.id} />
                    <span className="flex items-center gap-1">
                      <input
                        name="counted"
                        type="number"
                        min={0}
                        step={decimals ? "any" : 1}
                        inputMode={decimals ? "decimal" : "numeric"}
                        value={v}
                        onChange={(e) => setCounts({ ...counts, [r.id]: e.target.value })}
                        className="w-24 border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        aria-label={`Hitung fisik ${r.name}`}
                      />
                      <span className="text-xs text-gray-500">{r.unit}</span>
                      {v === "" && (
                        <button
                          type="button"
                          onClick={() => setCounts({ ...counts, [r.id]: String(r.stock) })}
                          className="ml-1 text-xs text-green-700 underline"
                        >
                          cocok
                        </button>
                      )}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-2 text-right font-semibold whitespace-nowrap ${
                      diff === null ? "text-gray-300" : diff < 0 ? "text-red-600" : diff > 0 ? "text-blue-700" : "text-green-700"
                    }`}
                  >
                    {diff === null ? "—" : diff === 0 ? "✓ cocok" : `${diff > 0 ? "+" : ""}${formatQty(diff)} ${r.unit}`}
                  </td>
                  <td className="px-4 py-2">
                    <input
                      name="itemNote"
                      maxLength={200}
                      placeholder={diff ? "mis. 2 pecah, hilang" : "opsional"}
                      className={`w-full min-w-40 border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 ${
                        diff ? "border-amber-400" : "border-gray-300"
                      }`}
                      aria-label={`Catatan ${r.name}`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-60">
          <span className="block text-xs text-gray-500 mb-1">Catatan umum opname (opsional)</span>
          <input
            name="note"
            maxLength={300}
            placeholder="mis. opname akhir bulan"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </label>
        <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2 text-sm transition disabled:opacity-60">
          Simpan opname ({filled.length} dihitung{off.length ? `, ${off.length} selisih` : ""})
        </SubmitButton>
      </div>
      <p className="text-xs text-gray-500">Baris yang kosong tidak ikut disimpan. Klik &quot;cocok&quot; kalau jumlah fisik sama dengan sistem.</p>
    </>
  );
}
