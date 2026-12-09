"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { recordFryingBatch } from "@/actions/materials";
import { FRY_YIELD, formatQty, roundQty, smallUnit } from "@/lib/materials";

type Mat = { id: string; name: string; unit: string; stock: number };

const input = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Frying batch: raw materials used → bawang goreng curah per grade (Grade A / B / C, one hasil
 * produksi each). Shows the usual-yield estimate (FRY_YIELD, 4 kg bawang merah → 1 kg) of the
 * inputs in the output unit (minyak in liter does not count), the total and the share per grade.
 */
type Props = { rawMaterials: Mat[]; outputs: Mat[]; today: string };

export default function FryingForm(props: Props) {
  return (
    <ActionForm action={recordFryingBatch} className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
      <Fields {...props} />
    </ActionForm>
  );
}

// Inside ActionForm so the fields (and this state) clear after each save.
function Fields({ rawMaterials, outputs, today }: Props) {
  const [qtys, setQtys] = useState<Record<string, string>>({});
  // Weight per grade (Grade A / B / C …): one field per hasil produksi.
  const [outQtys, setOutQtys] = useState<Record<string, string>>({});
  const num = (v: string | undefined) => Number(String(v ?? "").replace(",", ".")) || 0;

  // Raw materials are typed in their purchase unit (kg); the fried output per grade is weighed
  // in the small unit (gr) and sent in the stock unit (kg).
  const unit = outputs[0]?.unit ?? "kg";
  const small = smallUnit(unit);
  const inputKg = rawMaterials.filter((m) => m.unit === unit).reduce((t, m) => t + num(qtys[m.id]), 0);
  const estimate = inputKg > 0 ? Math.round(inputKg * FRY_YIELD * small.factor) : 0; // in gr
  const total = roundQty(outputs.reduce((t, o) => t + num(outQtys[o.id]), 0)); // in gr
  const pct = inputKg > 0 && total > 0 ? Math.round((total / small.factor / inputKg) * 100) : null;
  const target = Math.round(FRY_YIELD * 100);
  const off = pct !== null && Math.abs(pct - target) > 10;

  return (
    <>
      <div>
        <p className="text-sm font-semibold text-gray-800 mb-2">Bahan baku yang dipakai (kosongkan yang tidak dipakai)</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rawMaterials.map((m) => (
            <label key={m.id} className="flex items-center gap-2 text-sm">
              <input type="hidden" name="inputId" value={m.id} />
              <input
                name="inputQty"
                type="number"
                step="any"
                min={0}
                value={qtys[m.id] ?? ""}
                onChange={(e) => setQtys({ ...qtys, [m.id]: e.target.value })}
                className={`w-24 ${input}`}
                aria-label={m.name}
              />
              <span className="text-gray-500 w-10">{m.unit}</span>
              <span className="text-gray-900">
                {m.name} <span className="text-xs text-gray-400">(stok {formatQty(m.stock)})</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <p className="text-sm font-semibold text-gray-800 mb-2">
          Hasil goreng per grade (timbang; kosongkan grade yang tidak ada)
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {outputs.map((o) => (
            <label key={o.id} className="flex items-center gap-2 text-sm">
              <input type="hidden" name="outputId" value={o.id} />
              <input type="hidden" name="outputQty" value={num(outQtys[o.id]) ? String(num(outQtys[o.id]) / smallUnit(o.unit).factor) : ""} />
              <input
                type="number"
                step="any"
                min={0}
                value={outQtys[o.id] ?? ""}
                onChange={(e) => setOutQtys({ ...outQtys, [o.id]: e.target.value })}
                className={`w-24 ${input}`}
                aria-label={`${o.name} dalam ${smallUnit(o.unit).unit}`}
              />
              <span className="text-gray-500 w-10">{smallUnit(o.unit).unit}</span>
              <span className="text-gray-900">
                {o.name}
                {total > 0 && num(outQtys[o.id]) > 0 && outputs.length > 1 && (
                  <span className="text-xs text-gray-400"> · {Math.round((num(outQtys[o.id]) / total) * 100)}%</span>
                )}
              </span>
            </label>
          ))}
        </div>
        {(inputKg > 0 || total > 0) && (
          <p className={`mt-2 text-xs ${off ? "text-amber-700" : "text-gray-500"}`}>
            {inputKg > 0 && `Perkiraan: ${formatQty(inputKg)} ${unit} → ± ${formatQty(estimate)} ${small.unit} (patokan ${target}%, 4 : 1). `}
            {total > 0 && `Total hasil ${formatQty(total)} ${small.unit}`}
            {pct !== null && `, rendemen ${pct}%`}
            {total > 0 && "."}
            {off && " Jauh dari patokan, cek lagi timbangannya."}
            {outputs.length === 1 && estimate > 0 && !num(outQtys[outputs[0].id]) && (
              <button
                type="button"
                onClick={() => setOutQtys({ [outputs[0].id]: String(estimate) })}
                className="ml-2 text-green-700 underline"
              >
                pakai perkiraan
              </button>
            )}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Tanggal</span>
          <input name="date" type="date" required defaultValue={today} max={today} className={input} />
        </label>
        <label className="flex-1 min-w-40">
          <span className="block text-xs text-gray-500 mb-1">Catatan</span>
          <input name="note" maxLength={200} placeholder="opsional" className={`w-full ${input}`} />
        </label>
      </div>
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60">
        Simpan Produksi Goreng
      </SubmitButton>
    </>
  );
}
