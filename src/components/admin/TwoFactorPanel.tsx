"use client";

import { useActionState } from "react";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor, type TwoFactorState } from "@/actions/two-factor";
import PasswordInput from "@/components/admin/PasswordInput";
import QrImage from "@/components/admin/QrImage";

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";
const button = "bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-60";

function Message({ state }: { state: TwoFactorState }) {
  if (!state?.message) return null;
  return (
    <p role="status" className={`mb-3 rounded-lg border px-4 py-3 text-sm font-medium ${state.ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-700"}`}>
      {state.message}
    </p>
  );
}

function PasswordAndCode({ codeLabel, codeMax }: { codeLabel: string; codeMax: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">
        <span className="block text-gray-600 mb-1">Password Anda</span>
        <PasswordInput name="password" required className={input} autoComplete="current-password" />
      </label>
      <label className="text-sm">
        <span className="block text-gray-600 mb-1">{codeLabel}</span>
        <input name="code" required maxLength={codeMax} autoComplete="one-time-code" className={`${input} font-mono`} />
      </label>
    </div>
  );
}

export default function TwoFactorPanel({ enabled, codesLeft }: { enabled: boolean; codesLeft: number }) {
  const [setup, start, starting] = useActionState(startTwoFactor, null);
  const [confirmed, confirm, confirming] = useActionState(confirmTwoFactor, null);
  const [disabled, disable, disabling] = useActionState(disableTwoFactor, null);

  // First: these codes are shown once, also after the page itself knows that it is on.
  if (confirmed?.codes)
    return (
      <section className="bg-white rounded-xl border border-green-600 p-5">
        <h2 className="font-semibold text-gray-900 mb-1">✓ Login 2 langkah aktif</h2>
        <p className="text-sm text-gray-700 mb-3">
          Simpan kode cadangan ini di tempat aman, <strong>di luar HP Anda</strong>. Tiap kode berlaku satu kali, untuk masuk bila HP hilang. Kode ini tidak
          ditampilkan lagi.
        </p>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-gray-50 p-4 font-mono text-sm text-gray-900">
          {confirmed.codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <button type="button" onClick={() => window.location.reload()} className={`${button} mt-4`}>
          Sudah saya simpan
        </button>
      </section>
    );

  if (enabled)
    return (
      <section className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-1">Login 2 langkah: aktif</h2>
        <p className={`text-sm mb-4 ${codesLeft <= 2 ? "text-amber-700" : "text-gray-500"}`}>
          Sisa kode cadangan: {codesLeft}. Untuk kode baru atau ganti HP: matikan, lalu aktifkan lagi.
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-red-700">Matikan</summary>
          <form action={disable} className="mt-3 space-y-3">
            <Message state={disabled} />
            <PasswordAndCode codeLabel="Kode aplikasi / cadangan" codeMax={12} />
            <button type="submit" disabled={disabling} className="rounded-lg border border-red-300 px-5 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
              Matikan login 2 langkah
            </button>
          </form>
        </details>
      </section>
    );

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-900 mb-1">Login 2 langkah: belum aktif</h2>
      <p className="text-sm text-gray-500 mb-4">
        Selain password, masuk memerlukan kode 6 angka dari aplikasi di HP (Google Authenticator, Microsoft Authenticator, dan sejenisnya). Password yang bocor
        saja tidak cukup lagi. Disarankan untuk Admin, Direktur dan Keuangan.
      </p>
      {disabled?.ok && <Message state={disabled} />}
      {!setup?.secret || !setup.uri ? (
        <form action={start}>
          <Message state={setup} />
          <button type="submit" disabled={starting} className={button}>
            Aktifkan
          </button>
        </form>
      ) : (
        <form action={confirm} className="space-y-4">
          <div>
            <p className="text-sm text-gray-700 mb-2">1. Pindai kode QR ini dengan aplikasi authenticator.</p>
            <QrImage text={setup.uri} size={200} className="keep-colors" />
            <p className="mt-2 text-xs text-gray-500">
              Tidak bisa memindai? Ketik kunci ini: <span className="font-mono text-gray-900 break-all">{setup.secret}</span>
            </p>
          </div>
          <p className="text-sm text-gray-700">2. Isi password Anda dan kode yang tampil di aplikasi.</p>
          <Message state={confirmed} />
          <PasswordAndCode codeLabel="Kode 6 angka" codeMax={7} />
          <button type="submit" disabled={confirming} className={button}>
            Konfirmasi
          </button>
        </form>
      )}
    </section>
  );
}
