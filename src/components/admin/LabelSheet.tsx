"use client";

import { useState } from "react";
import Link from "next/link";
import { SENDER, type LabelData } from "@/lib/shipping";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const SIZES = {
  "100x150": { label: "Label thermal 100 × 150 mm", css: "100mm 150mm", width: "100mm", height: "150mm" },
  a6: { label: "A6 (105 × 148 mm, kertas biasa)", css: "A6", width: "105mm", height: "148mm" },
} as const;
type Size = keyof typeof SIZES;

/** Edit the label fields (only for this print, nothing is saved), preview, then print. */
export default function LabelSheet({ initial }: { initial: LabelData }) {
  const [d, setD] = useState(initial);
  const [size, setSize] = useState<Size>("100x150");
  const [fragile, setFragile] = useState(true);
  const set = (k: keyof LabelData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });
  const s = SIZES[size];
  const kg = d.weight > 0 ? `${(d.weight / 1000).toLocaleString("id-ID", { maximumFractionDigits: 2 })} kg` : "";

  return (
    <div>
      {/* Only the label itself is printed, on a page the size of the label. */}
      <style>{`@media print {
        @page { size: ${s.css}; margin: 0; }
        body * { visibility: hidden; }
        #label, #label * { visibility: visible; }
        #label { position: absolute; left: 0; top: 0; border: none !important; }
      }`}</style>

      <div className="print:hidden mb-6">
        <Link href="/admin/orders" className="text-sm text-green-700 hover:underline">
          ← Pesanan
        </Link>
        <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-1">Cetak Label Pengiriman</h1>
        <p className="text-sm text-gray-500 mb-4">
          Data terisi dari pesanan. Lengkapi yang kurang (mis. alamat lengkap dari WhatsApp), lalu cetak. Perubahan di sini hanya untuk
          label, tidak mengubah pesanan.
        </p>

        <div className="grid gap-3 sm:grid-cols-2 max-w-3xl">
          <label>
            <span className="block text-xs text-gray-500 mb-1">Nama penerima</span>
            <input value={d.name} onChange={set("name")} className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">No. HP penerima</span>
            <input value={d.phone} onChange={set("phone")} className={field} />
          </label>
          <label className="sm:col-span-2">
            <span className="block text-xs text-gray-500 mb-1">Alamat lengkap penerima</span>
            <textarea value={d.address} onChange={set("address")} rows={3} placeholder="Jalan, RT/RW, kelurahan, kecamatan, kota, kode pos" className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">Kurir / layanan</span>
            <input value={d.courier} onChange={set("courier")} placeholder="mis. JNE REG, J&T, SiCepat" className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">No. resi (opsional)</span>
            <input value={d.trackingNo ?? ""} onChange={set("trackingNo")} placeholder="diisi otomatis kalau sudah diinput" className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">Catatan di label</span>
            <input value={d.note} onChange={set("note")} placeholder="opsional" className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">Ukuran kertas</span>
            <select value={size} onChange={(e) => setSize(e.target.value as Size)} className={field}>
              {Object.entries(SIZES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm self-end pb-2">
            <input type="checkbox" checked={fragile} onChange={(e) => setFragile(e.target.checked)} className="accent-green-700" />
            Tulis &quot;MAKANAN · JANGAN DIBANTING&quot;
          </label>
        </div>
        {!d.address.trim() && <p className="mt-2 text-sm text-amber-700">⚠ Alamat penerima masih kosong.</p>}
        <button
          type="button"
          onClick={() => window.print()}
          className="mt-4 px-6 py-2.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800"
        >
          🖨️ Cetak label
        </button>
        <p className="mt-2 text-xs text-gray-500">Di jendela cetak: pilih printer label, ukuran kertas sesuai pilihan di atas, margin &quot;Tidak ada&quot;, skala 100%.</p>
      </div>

      <div
        id="label"
        className="bg-white text-black border border-dashed border-gray-400 mx-auto sm:mx-0 overflow-hidden flex flex-col"
        style={{ width: s.width, height: s.height, padding: "4mm", fontFamily: "Arial, sans-serif" }}
      >
        <div className="flex items-start justify-between border-b-2 border-black pb-1.5">
          <div>
            <p style={{ fontSize: "14pt" }} className="font-extrabold leading-tight">
              HUNAY
            </p>
            <p style={{ fontSize: "7pt" }}>{d.channel}</p>
          </div>
          <div className="text-right" style={{ fontSize: "7.5pt" }}>
            <p className="font-bold" style={{ fontSize: "9pt" }}>
              {d.orderNo}
            </p>
            <p>{d.date}</p>
          </div>
        </div>

        <div className="py-1.5 border-b border-black">
          <p style={{ fontSize: "7pt" }} className="font-bold uppercase tracking-wide">
            Penerima
          </p>
          <p style={{ fontSize: "13pt" }} className="font-extrabold leading-tight break-words">
            {d.name || "—"}
          </p>
          <p style={{ fontSize: "11pt" }} className="font-bold">
            {d.phone}
          </p>
          <p style={{ fontSize: "9.5pt" }} className="leading-snug whitespace-pre-line break-words">
            {d.address}
          </p>
        </div>

        <div className="flex border-b border-black" style={{ fontSize: "9pt" }}>
          <div className="flex-1 py-1 pr-1 border-r border-black">
            <p style={{ fontSize: "7pt" }} className="font-bold uppercase">
              Kurir
            </p>
            <p className="font-bold">{d.courier || "—"}</p>
            {d.trackingNo && (
              <p className="font-mono font-bold" style={{ fontSize: "10pt" }}>
                {d.trackingNo}
              </p>
            )}
          </div>
          <div className="w-1/3 py-1 pl-1.5">
            <p style={{ fontSize: "7pt" }} className="font-bold uppercase">
              Berat
            </p>
            <p className="font-bold">{kg || "—"}</p>
          </div>
        </div>

        <div className="py-1 border-b border-black flex-1 overflow-hidden" style={{ fontSize: "8pt" }}>
          <p style={{ fontSize: "7pt" }} className="font-bold uppercase">
            Isi paket
          </p>
          {d.items.map((i, idx) => (
            <p key={idx} className="leading-tight">
              {i.quantity} × {i.name}
            </p>
          ))}
          {d.note && <p className="mt-1 italic">Catatan: {d.note}</p>}
        </div>

        <div className="pt-1.5" style={{ fontSize: "7.5pt" }}>
          <p style={{ fontSize: "7pt" }} className="font-bold uppercase">
            Pengirim
          </p>
          <p className="font-bold">{SENDER.name}</p>
          <p>{SENDER.phone}</p>
          <p className="leading-tight">{SENDER.address}</p>
          {fragile && (
            <p className="mt-1.5 text-center font-extrabold border-2 border-black py-0.5" style={{ fontSize: "9pt" }}>
              MAKANAN · JANGAN DIBANTING
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
