"use client";

import { useState, useTransition } from "react";

const input = "border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Inline form to fill in or fix the buyer's name and phone on a recorded order, and for
 * TikTok/Shopee the marketplace fee (often final only after the payout).
 */
export default function CustomerEdit({
  name,
  phone,
  fee,
  action,
}: {
  name: string | null;
  phone: string | null;
  /** undefined = no fee field (POS). */
  fee?: number;
  action: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-green-700 font-semibold">
        {fee !== undefined ? "✎ Ubah pembeli / potongan" : name || phone ? "✎ Ubah pembeli" : "+ Isi nama / no. HP"}
      </button>
    );
  }

  return (
    <form
      action={(fd) =>
        startTransition(async () => {
          await action(fd);
          setOpen(false);
        })
      }
      className="flex flex-wrap items-center gap-2"
    >
      <input name="customerName" defaultValue={name ?? ""} maxLength={120} placeholder="Nama pembeli" autoComplete="off" className={input} />
      <input name="customerPhone" defaultValue={phone ?? ""} maxLength={30} type="tel" inputMode="tel" placeholder="No. HP (08…)" autoComplete="off" className={input} />
      {fee !== undefined && (
        <label className="flex items-center gap-1 text-sm text-gray-600">
          Potongan Rp
          <input name="platformFee" type="number" min={0} defaultValue={fee} className={`${input} w-28`} />
        </label>
      )}
      <button type="submit" disabled={pending} className="px-3 py-1 bg-green-700 text-white rounded-lg text-sm disabled:opacity-60">
        {pending ? "Menyimpan…" : "Simpan"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="text-sm text-gray-500">
        Batal
      </button>
    </form>
  );
}
