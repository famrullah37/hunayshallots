"use client";

import { useState } from "react";
import jsQR from "jsqr";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import QrImage from "@/components/admin/QrImage";
import { saveAccount } from "@/actions/accounts";
import { ACCOUNT_TYPES, parseQris } from "@/lib/accounts";

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export type AccountValues = {
  id: string;
  name: string;
  type: string;
  bankName: string | null;
  accountNumber: string | null;
  holderName: string | null;
  qrisPayload: string | null;
  sortOrder: number;
};

/** Add or edit an account. A QRIS can be read from a photo/screenshot of the QR, or pasted as text. */
export default function AccountForm({ account }: { account?: AccountValues }) {
  return (
    <ActionForm action={saveAccount} className="space-y-3">
      <Fields account={account} />
    </ActionForm>
  );
}

function Fields({ account }: { account?: AccountValues }) {
  const [type, setType] = useState(account?.type ?? "bank");
  const [qris, setQris] = useState(account?.qrisPayload ?? "");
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
      {account && <input type="hidden" name="id" value={account.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Nama akun</span>
          <input name="name" required maxLength={80} defaultValue={account?.name} placeholder="mis. Kas Toko, BCA Usaha" className={field} />
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Jenis</span>
          <select name="type" value={type} onChange={(e) => setType(e.target.value)} className={field}>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.icon} {t.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {type !== "tunai" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="block text-xs text-gray-500 mb-1">{type === "bank" ? "Bank" : "Penyedia"}</span>
            <input name="bankName" maxLength={60} defaultValue={account?.bankName ?? ""} placeholder={type === "bank" ? "BCA" : "DANA / GoPay"} className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">No. rekening / akun</span>
            <input name="accountNumber" maxLength={40} defaultValue={account?.accountNumber ?? ""} className={field} />
          </label>
          <label>
            <span className="block text-xs text-gray-500 mb-1">Atas nama</span>
            <input name="holderName" maxLength={80} defaultValue={account?.holderName ?? ""} className={field} />
          </label>
        </div>
      )}

      {/* QRIS money lands in a bank account or e-wallet, never in the cash drawer. */}
      {type !== "tunai" && (
      <div className="rounded-lg border border-gray-200 p-3">
        <p className="text-sm font-medium text-gray-800">
          QRIS statis <span className="font-normal text-gray-400">(opsional)</span>
        </p>
        <p className="text-xs text-gray-500 mb-2">
          Upload foto / screenshot QRIS dari bank atau aplikasi merchant. Di POS, QRIS ini otomatis dijadikan QRIS dinamis dengan
          nominal belanja, jadi pembeli tidak perlu mengetik jumlah.
        </p>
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
            {qris && (
              <button type="button" onClick={() => setQris("")} className="text-xs text-gray-500 hover:text-red-600">
                Hapus QRIS
              </button>
            )}
          </div>
          {check?.ok && <QrImage text={qris.replace(/\s+/g, "")} size={120} className="rounded border border-gray-200" />}
        </div>
      </div>
      )}

      <div className="flex items-end gap-3">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Urutan</span>
          <input name="sortOrder" type="number" defaultValue={account?.sortOrder ?? 0} className={`${field} w-24`} />
        </label>
        <SubmitButton className="px-5 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
          {account ? "Simpan" : "Tambah akun"}
        </SubmitButton>
      </div>
    </>
  );
}
