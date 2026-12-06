"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { saveOpening } from "@/actions/opening";
import { formatIDR } from "@/lib/currency";
import { formatQty } from "@/lib/materials";

type Row = { id: string; name: string; unit: string; stock: number; suggested: number | null };

const input = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/** Opening stock sheet: quantity + value per unit for each item; the total shows while typing. */
export default function OpeningForm({ scope, rows }: { scope: string; rows: Row[] }) {
  return (
    <ActionForm action={saveOpening.bind(null, scope)} className="space-y-4">
      <Sheet rows={rows} decimals={scope !== "produk"} />
    </ActionForm>
  );
}

function Sheet({ rows, decimals }: { rows: Row[]; decimals: boolean }) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cost, setCost] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.filter((r) => r.suggested).map((r) => [r.id, String(r.suggested)])),
  );
  const value = (r: Row) => (Number((qty[r.id] ?? "").replace(",", ".")) || 0) * (Number((cost[r.id] ?? "").replace(/\D/g, "")) || 0);
  const total = rows.reduce((s, r) => s + value(r), 0);
  const filled = rows.filter((r) => (qty[r.id] ?? "") !== "").length;

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Barang</th>
              <th className="px-4 py-3 font-medium text-right">Stok sekarang</th>
              <th className="px-4 py-3 font-medium">Jumlah stok awal</th>
              <th className="px-4 py-3 font-medium">Harga per satuan</th>
              <th className="px-4 py-3 font-medium text-right">Nilai</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => {
              const c = (cost[r.id] ?? "").replace(/\D/g, "");
              return (
                <tr key={r.id}>
                  <td className="px-4 py-2 text-gray-900">{r.name}</td>
                  <td className="px-4 py-2 text-right text-gray-500 whitespace-nowrap">
                    {formatQty(r.stock)} {r.unit}
                  </td>
                  <td className="px-4 py-2">
                    <input type="hidden" name="itemId" value={r.id} />
                    <span className="flex items-center gap-1">
                      <input
                        name="quantity"
                        type="number"
                        min={0}
                        step={decimals ? "any" : 1}
                        value={qty[r.id] ?? ""}
                        onChange={(e) => setQty({ ...qty, [r.id]: e.target.value })}
                        className={`w-24 ${input}`}
                        aria-label={`Jumlah ${r.name}`}
                      />
                      <span className="text-xs text-gray-500">{r.unit}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-1">
                      <span className="text-xs text-gray-500">Rp</span>
                      <input
                        name="unitCost"
                        inputMode="numeric"
                        value={c ? Number(c).toLocaleString("id-ID") : ""}
                        onChange={(e) => setCost({ ...cost, [r.id]: e.target.value })}
                        placeholder="0"
                        className={`w-28 ${input}`}
                        aria-label={`Harga per ${r.unit} ${r.name}`}
                      />
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right whitespace-nowrap text-gray-700">{value(r) ? formatIDR(Math.round(value(r))) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 font-semibold">
              <td className="px-4 py-3" colSpan={4}>
                Total nilai stok awal
              </td>
              <td className="px-4 py-3 text-right">{formatIDR(Math.round(total))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex-1 min-w-60">
          <span className="block text-xs text-gray-500 mb-1">Catatan (opsional)</span>
          <input name="note" maxLength={300} placeholder="mis. stok saat mulai pakai aplikasi" className={`w-full ${input} py-2`} />
        </label>
        <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2 text-sm transition disabled:opacity-60">
          Simpan stok awal ({filled} barang)
        </SubmitButton>
      </div>
    </>
  );
}
