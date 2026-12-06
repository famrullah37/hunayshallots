"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { recordFryingBatch } from "@/actions/materials";
import { FRY_YIELD, formatQty, roundQty } from "@/lib/materials";

type Mat = { id: string; name: string; unit: string; stock: number };

const input = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Frying batch: raw materials used → bawang goreng curah. The output weight is pre-filled from
 * the usual yield (FRY_YIELD, 4 kg bawang merah → 1 kg) of the inputs in the output's unit
 * (minyak in liter does not count), and can be changed to the weighed result.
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
  const [outputId, setOutputId] = useState(outputs[0]?.id ?? "");
  const [outputQty, setOutputQty] = useState("");
  const [touched, setTouched] = useState(false);

  const output = outputs.find((o) => o.id === outputId);
  const inputKg = rawMaterials
    .filter((m) => m.unit === output?.unit)
    .reduce((s, m) => s + (Number(String(qtys[m.id] ?? "").replace(",", ".")) || 0), 0);
  const estimate = inputKg > 0 ? roundQty(inputKg * FRY_YIELD) : 0;
  const shown = touched ? outputQty : estimate ? String(estimate) : "";
  const actual = Number(shown.replace(",", ".")) || 0;
  const pct = inputKg > 0 && actual > 0 ? Math.round((actual / inputKg) * 100) : null;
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
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Hasilnya</span>
          <select name="outputId" required value={outputId} onChange={(e) => setOutputId(e.target.value)} className={input}>
            {outputs.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.unit})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Berat hasil (timbang)</span>
          <input
            name="outputQty"
            type="number"
            step="any"
            min={0}
            required
            value={shown}
            onChange={(e) => {
              setTouched(true);
              setOutputQty(e.target.value);
            }}
            className={`w-28 ${input}`}
          />
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Tanggal</span>
          <input name="date" type="date" required defaultValue={today} max={today} className={input} />
        </label>
        <label className="flex-1 min-w-40">
          <span className="block text-xs text-gray-500 mb-1">Catatan</span>
          <input name="note" maxLength={200} placeholder="opsional" className={`w-full ${input}`} />
        </label>
      </div>
      {inputKg > 0 && (
        <p className={`text-xs ${off ? "text-amber-700" : "text-gray-500"}`}>
          Perkiraan: {formatQty(inputKg)} {output?.unit} → ± {formatQty(estimate)} {output?.unit} (rendemen biasa {target}%, 4 : 1).
          {pct !== null && ` Rendemen batch ini ${pct}%.`}
          {off && " Jauh dari biasanya, cek lagi timbangannya."}
          {touched && estimate > 0 && String(estimate) !== outputQty && (
            <button
              type="button"
              onClick={() => {
                setTouched(false);
                setOutputQty("");
              }}
              className="ml-2 text-green-700 underline"
            >
              pakai perkiraan
            </button>
          )}
        </p>
      )}
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-6 py-2.5 text-sm transition disabled:opacity-60">
        Simpan Produksi Goreng
      </SubmitButton>
    </>
  );
}
