import { addCashEntry } from "@/actions/cash";
import { STAFF_BACKDATE_DAYS, categoriesFor } from "@/lib/cash";
import { addDays, toWibDate } from "@/lib/period";

const input = "border border-gray-300 rounded-lg px-3 py-2 text-sm";

/** Record cash in/out. Employees get no owner-only categories and may backdate only a few days. */
export default function CashEntryForm({ isAdmin }: { isAdmin: boolean }) {
  const today = toWibDate(new Date());
  const categories = categoriesFor(isAdmin);
  return (
    <form
      action={addCashEntry}
      className="bg-white rounded-xl border border-gray-200 p-4 mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-[auto_1fr_auto_2fr_auto] items-end"
    >
      <label className="grid gap-1 text-sm text-gray-600">
        Tanggal
        <input
          type="date"
          name="date"
          defaultValue={today}
          max={today}
          min={isAdmin ? undefined : addDays(today, -STAFF_BACKDATE_DAYS)}
          required
          className={input}
        />
      </label>
      <label className="grid gap-1 text-sm text-gray-600">
        Kategori
        <select name="kind" required defaultValue="" className={input}>
          <option value="" disabled>
            Pilih…
          </option>
          <optgroup label="Kas keluar">
            {categories.out.map((c) => (
              <option key={c} value={`out:${c}`}>
                {c}
              </option>
            ))}
          </optgroup>
          <optgroup label="Kas masuk">
            {categories.in.map((c) => (
              <option key={c} value={`in:${c}`}>
                {c}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <label className="grid gap-1 text-sm text-gray-600">
        Jumlah (Rp)
        <input type="number" name="amount" min={1} step={1} required inputMode="numeric" className={`${input} w-40`} />
      </label>
      <label className="grid gap-1 text-sm text-gray-600">
        Keterangan
        <input type="text" name="note" maxLength={300} placeholder="mis. bawang merah 50 kg" className={input} />
      </label>
      <button
        type="submit"
        className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-4 py-2 text-sm transition"
      >
        Simpan
      </button>
    </form>
  );
}
