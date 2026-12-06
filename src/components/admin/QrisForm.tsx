"use client";

import { useState } from "react";
import jsQR from "jsqr";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import QrImage from "@/components/admin/QrImage";
import { saveAccountQris } from "@/actions/accounts";
import { parseQris } from "@/lib/accounts";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

type Option = { id: string; name: string; hasQris: boolean };

/** Set the QRIS shown in the POS: pick the receiving account, then upload a photo/screenshot or paste the code. */
export default function QrisForm({ accounts }: { accounts: Option[] }) {
  return (
    <ActionForm action={saveAccountQris} className="space-y-3">
      <Fields accounts={accounts} />
    </ActionForm>
  );
}

function Fields({ accounts }: { accounts: Option[] }) {
  const [qris, setQris] = useState("");
  const [readError, setReadError] = useState("");
  const check = qris.trim() ? parseQris(qris.replace(/\s+/g, "")) : null;

  /** Decode the QR in an uploaded image with jsQR (works on every browser). */
  const readImage = async (file: File) => {
    setReadError("");
    try {
      const bitmap = await createImageBitmap(file);
      // Large photos are scaled down: jsQR is slow on 12 MP images and does not need them.
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
      if (!code?.data) setReadError("QR tidak terbaca. Coba foto yang lebih jelas / tidak miring, atau screenshot QRIS-nya.");
      else setQris(code.data);
    } catch {
      setReadError("Gambar tidak bisa dibuka.");
    }
  };

  return (
    <>
      <label className="block max-w-sm">
        <span className="block text-xs text-gray-500 mb-1">Uang QRIS masuk ke</span>
        <select name="accountId" required defaultValue={accounts.length === 1 ? accounts[0].id : ""} className={field}>
          <option value="">— pilih rekening / e-wallet —</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.hasQris ? " (ganti QRIS)" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-1 min-w-56 space-y-2">
          <input
            type="file"
            accept="image/*"
            onChange={(e) => e.target.files?.[0] && readImage(e.target.files[0])}
            className="block text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-green-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-green-700"
          />
          <textarea
            name="qrisPayload"
            required
            value={qris}
            onChange={(e) => setQris(e.target.value)}
            rows={3}
            placeholder="atau tempel isi kode QRIS (diawali 000201…)"
            className={`${field} font-mono text-xs`}
          />
          {readError && <p className="text-xs text-red-600">{readError}</p>}
          {check && !check.ok && <p className="text-xs text-red-600">⚠ {check.error}</p>}
          {check?.ok && (
            <p className="text-xs text-green-700">
              ✓ QRIS valid · {check.info.merchant}
              {check.info.city && `, ${check.info.city}`}
              {check.info.dynamic && " (ini QRIS dinamis; tetap bisa dipakai, nominal akan diganti)"}
            </p>
          )}
        </div>
        {check?.ok && <QrImage text={qris.replace(/\s+/g, "")} size={120} className="rounded border border-gray-200" />}
      </div>
      <SubmitButton className="px-5 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
        Simpan QRIS
      </SubmitButton>
    </>
  );
}
