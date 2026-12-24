import Link from "next/link";
import { encryptExistingData, getEncryptionStatus } from "@/actions/encryption";
import { requireAdmin } from "@/actions/auth";
import { getUsdRate, updateUsdRate } from "@/actions/settings";
import { getPlatformFeeRates, updatePlatformFeeRates } from "@/actions/costs";
import { getGoLiveSettings, getResetPreview, resetTrialData, saveGoLiveDate } from "@/actions/golive";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import PasswordInput from "@/components/admin/PasswordInput";
import { formatWibDate, toWibDate } from "@/lib/period";
import { saveDocPhone, saveSignature } from "@/actions/signature";
import { getDocPhone } from "@/lib/doc-contact";
import { saveDpPercent } from "@/actions/deposits";
import { getDpPercent } from "@/lib/deposit-server";
import { saveExportSettings } from "@/actions/exports";
import { getExportSettings } from "@/lib/export-settings";
import { INCOTERMS } from "@/lib/export-docs";
import { getSignature } from "@/lib/signature";
import SignaturePad from "@/components/admin/SignaturePad";
import CompanyStamp from "@/components/admin/CompanyStamp";
import CompanyLogo from "@/components/admin/CompanyLogo";
import { getCompanyProfile } from "@/lib/company-profile";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengaturan | Hunay Admin" };

export default async function SettingsPage() {
  await requireAdmin();
  const [{ rate: usdRate, updatedAt }, feeRates, goLive] = await Promise.all([getUsdRate(), getPlatformFeeRates(), getGoLiveSettings()]);
  const preview = goLive.live ? [] : await getResetPreview();
  const encryption = await getEncryptionStatus();
  const signature = await getSignature();
  const dpPercent = await getDpPercent();
  const exportSettings = await getExportSettings();
  const docPhone = await getDocPhone();
  const company = await getCompanyProfile();

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold text-gray-900">Pengaturan</h1>

      {/* Encryption of bank account numbers and holder names */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">🔒 Enkripsi data rekening</h2>
        <p className="text-sm text-gray-500 mb-3">
          No. rekening dan nama pemilik rekening (vendor, akun kas/bank, pengajuan transfer) disimpan terenkripsi, jadi tetap aman
          kalau salinan database atau backup bocor. Kuncinya hanya ada di server.
        </p>
        {!encryption.ready ? (
          <p className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            Kunci enkripsi belum diatur di server (<code>DATA_ENCRYPTION_KEY</code>). No. rekening baru belum bisa disimpan. Hubungi admin teknis.
          </p>
        ) : encryption.pending > 0 ? (
          <ActionForm action={encryptExistingData} className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-amber-800">{encryption.pending} data rekening lama masih belum terenkripsi.</span>
            <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
              Enkripsi sekarang
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-sm text-green-700">✓ Aktif. Semua data rekening terenkripsi.</p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">📄 Product Specification Sheet</h2>
        <p className="text-sm text-gray-500 mb-3">
          Lembar spesifikasi produk untuk pembeli luar negeri (tombol &quot;Download Spec Sheet&quot; di halaman Wholesale). Isinya bisa
          diubah kapan saja: produk, spesifikasi, MOQ, sertifikat, kontak.
        </p>
        <Link href="/admin/settings/spec-sheet" className="inline-block px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800">
          Ubah spec sheet
        </Link>
      </div>

      {/* Exporter data for the export documents */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">🌏 Ekspor (dokumen USD)</h2>
        <p className="text-sm text-gray-500 mb-3">
          Dicetak di Proforma Invoice dan Commercial Invoice. No. rekening disimpan terenkripsi. Incoterm, pelabuhan dan syarat bayar
          menjadi isian awal penawaran ekspor baru (bisa diubah per penawaran).
        </p>
        <ActionForm action={saveExportSettings} className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["bankName", "Bank (untuk T/T USD)", "mis. Bank Mandiri"],
              ["bankAccount", "No. rekening USD", "hanya angka / huruf"],
              ["bankHolder", "Beneficiary (atas nama)", "CV. Dua Putri Sholehah"],
              ["swift", "SWIFT / BIC", "mis. BMRIIDJA"],
              ["bankAddress", "Alamat bank", "cabang dan kota"],
              ["nib", "NIB eksportir", "Nomor Induk Berusaha"],
              ["port", "Port of loading bawaan", "Tanjung Perak, Surabaya, Indonesia"],
              ["leadTime", "Lead time bawaan", "mis. 14–21 days after deposit"],
            ] as const
          ).map(([name, labelText, placeholder]) => (
            <label key={name}>
              <span className="block text-xs text-gray-500 mb-1">{labelText}</span>
              <input name={name} maxLength={300} defaultValue={exportSettings[name]} placeholder={placeholder} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            </label>
          ))}
          <label>
            <span className="block text-xs text-gray-500 mb-1">Incoterm bawaan</span>
            <select name="incoterm" defaultValue={exportSettings.incoterm} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
              {INCOTERMS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-2">
            <span className="block text-xs text-gray-500 mb-1">Payment terms bawaan</span>
            <input name="terms" maxLength={300} defaultValue={exportSettings.terms} placeholder="T/T 30% deposit, 70% before shipment" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <div className="sm:col-span-2">
            <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
              Simpan data ekspor
            </SubmitButton>
          </div>
        </ActionForm>
      </div>

      {/* Reseller DP rule */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">DP pesanan Reseller / B2B</h2>
        <p className="text-sm text-gray-500 mb-3">
          Pesanan Reseller (termasuk dari Quotation) baru boleh <strong>Diproses</strong> setelah DP minimal ini dibayar, dan baru
          boleh <strong>Dikirim</strong> setelah lunas, kecuali Admin / Keuangan memberi izin tempo di pesanannya.
        </p>
        <ActionForm action={saveDpPercent} className="flex items-end gap-3">
          <label>
            <span className="block text-xs text-gray-500 mb-1">DP minimal (%)</span>
            <input name="percent" type="number" min={0} max={100} step={1} defaultValue={dpPercent} className="w-24 border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
            Simpan
          </SubmitButton>
        </ActionForm>
      </div>

      {/* Signature printed on invoices and quotations */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">✍️ Tanda tangan dokumen</h2>
        <p className="text-sm text-gray-500 mb-4">
          Dicetak di Invoice dan Quotation bila dipilih <strong>Tanda tangan digital</strong>; pilihan <strong>Manual</strong>{" "}
          menyisakan ruang untuk tanda tangan basah. Gambar disimpan di database (tidak punya alamat publik) dan hanya tampil
          untuk tim yang login.
        </p>
        <ActionForm action={saveSignature} className="space-y-4">
          <SignaturePad name="image" saved={signature.image} label="Tanda tangan (tulis di kotak atau upload foto di kertas putih)" />
          <div className="rounded-lg border border-gray-200 p-3">
            <p className="text-sm font-medium text-gray-700 mb-2">Stempel perusahaan</p>
            <div className="flex flex-wrap items-center gap-4">
              <CompanyStamp size={110} />
              <label className="flex items-start gap-2 text-sm text-gray-700 max-w-sm">
                <input type="checkbox" name="stampAuto" value="1" defaultChecked={company.stampAuto} className="mt-0.5 accent-green-600" />
                <span>
                  <strong>Pakai stempel digital ini</strong> di Invoice &amp; Quotation (saat dipilih Tanda tangan digital). Kalau upload
                  gambar stempel asli di bawah, gambar itu yang dipakai.
                </span>
              </label>
            </div>
          </div>
          <SignaturePad name="stamp" saved={signature.stamp} label="Gambar stempel asli (opsional, hasil scan cap CV)" />
          <div className="flex items-center gap-3 text-sm text-gray-600">
            {!company.logo && <CompanyLogo size={48} />}
            <span>{company.logo ? "Logo CV tersimpan (lihat di bawah)." : "Logo sementara (dummy) di kop. Upload logo asli di bawah untuk menggantinya."}</span>
          </div>
          <SignaturePad name="logo" saved={company.logo} label="Logo CV di kop (upload gambar logo asli)" />
          <label className="block">
            <span className="block text-xs text-gray-500 mb-1">Merek di bawah nama CV (pisahkan dengan koma)</span>
            <input name="brands" maxLength={120} defaultValue={company.brands} placeholder="mis. Hunay, Merek Baru" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="block text-xs text-gray-500 mb-1">Nama penanda tangan</span>
              <input name="name" maxLength={80} defaultValue={signature.name ?? ""} placeholder="mis. Nurul" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            </label>
            <label>
              <span className="block text-xs text-gray-500 mb-1">Jabatan</span>
              <input name="title" maxLength={80} defaultValue={signature.title ?? ""} placeholder="mis. Direktur" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
            </label>
          </div>
          <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
            Simpan tanda tangan
          </SubmitButton>
        </ActionForm>
        <ActionForm action={saveDocPhone} className="mt-6 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-4">
          <label>
            <span className="block text-xs text-gray-500 mb-1">No. HP / WA admin di kop Invoice &amp; Quotation</span>
            <input name="phone" maxLength={30} defaultValue={docPhone} placeholder="mis. 0813-3570-4143" className="w-56 border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
            Simpan no. HP
          </SubmitButton>
          <p className="basis-full text-xs text-gray-400">Kosongkan untuk memakai nomor usaha (sama dengan label pengiriman).</p>
        </ActionForm>
      </div>

      {/* Go-live date and trial reset */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-2xl">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-gray-800 mb-1">Tanggal go-live</h2>
          <Link href="/admin/settings/golive" className="text-sm font-semibold text-green-700 hover:underline">
            ✅ Daftar periksa go-live →
          </Link>
        </div>
        <p className="text-sm text-gray-500 mb-4">
          {goLive.live
            ? `Sudah live sejak ${formatWibDate(goLive.date)}. Laporan Kas, Laba Rugi, Neraca dan Penjualan hanya menghitung transaksi mulai tanggal ini.`
            : `Sekarang mode uji coba. Mulai ${formatWibDate(goLive.date)}, laporan keuangan hanya menghitung transaksi sejak tanggal itu; data uji coba sebelumnya tidak ikut dihitung.`}
        </p>
        <ActionForm action={saveGoLiveDate} className="flex flex-wrap items-end gap-3">
          <label>
            <span className="block text-xs text-gray-500 mb-1">Mulai pembukuan resmi</span>
            <input name="date" type="date" required defaultValue={goLive.date} className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          </label>
          <SubmitButton className="px-5 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">Simpan</SubmitButton>
        </ActionForm>

        {!goLive.live && (
          <details className="mt-6 rounded-lg border border-red-200 bg-red-50/50 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-red-700">Reset data uji coba…</summary>
            <p className="mt-3 text-sm text-gray-700">
              Menghapus semua pesanan (TikTok, Shopee, Instagram, reseller, POS, hunayshallots.com, bawanghunay.com) dan semua
              transaksi uji coba; saldo akun kas/bank jadi 0 dan stok bahan baku / kemasan / curah jadi 0.{" "}
              <strong>Tetap disimpan:</strong> produk beserta stoknya, harga, HPP, data bahan, resep, vendor, akun kas/bank, tim,
              pengaturan, konten website, dan permintaan penawaran (RFQ). Hanya bisa dipakai sebelum tanggal go-live.
              {goLive.resetAt && ` Terakhir direset ${formatWibDate(toWibDate(new Date(goLive.resetAt)))}.`}
            </p>
            <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
              {preview.map((p) => (
                <li key={p.label} className="flex justify-between gap-2 rounded bg-white px-3 py-1.5">
                  <span className="text-gray-600">{p.label}</span>
                  <strong className={p.n ? "text-red-700" : "text-gray-400"}>{p.n}</strong>
                </li>
              ))}
            </ul>
            <ActionForm action={resetTrialData} className="mt-4 flex flex-wrap items-end gap-3">
              <label>
                <span className="block text-xs text-gray-500 mb-1">Ketik RESET</span>
                <input name="confirm" required autoComplete="off" className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </label>
              <label>
                <span className="block text-xs text-gray-500 mb-1">Password akun Anda</span>
                <span className="block w-52">
                  <PasswordInput name="password" required autoComplete="current-password" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                </span>
              </label>
              <SubmitButton className="px-5 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-60">
                Hapus data uji coba
              </SubmitButton>
            </ActionForm>
            <p className="mt-3 text-xs text-gray-500">Setelah reset: isi Stok Awal bahan (menu Stok) dan catat Modal / saldo awal di Kas.</p>
          </details>
        )}
      </div>

      {/* USD exchange rate */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">Kurs Dolar (USD)</h2>
        <p className="text-sm text-gray-500 mb-5">
          Digunakan untuk menampilkan harga produk dan ongkir dalam Dolar AS ($) ke pengunjung
          berbahasa Inggris — untuk pembeli luar negeri. Harga asli tetap tersimpan dalam Rupiah.
        </p>

        <form action={updateUsdRate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">1 USD = berapa Rupiah?</label>
            <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-green-500">
              <span className="bg-gray-50 px-3 py-2 text-sm text-gray-500 border-r border-gray-300 font-medium select-none">
                Rp
              </span>
              <input
                name="usd_rate"
                type="number"
                defaultValue={usdRate}
                min={1000}
                max={100000}
                step={1}
                required
                className="flex-1 px-3 py-2 text-sm focus:outline-none"
                placeholder="15800"
              />
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Contoh: produk Rp 30.000 akan tampil sebagai $
              {(30000 / usdRate).toFixed(2)} di halaman berbahasa Inggris.
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {updatedAt
                ? `Terakhir diubah: ${updatedAt.toLocaleString("id-ID", {
                    dateStyle: "long",
                    timeStyle: "short",
                    timeZone: "Asia/Jakarta",
                  })} WIB`
                : "Belum pernah diubah (memakai kurs bawaan)."}
            </p>
          </div>

          <button
            type="submit"
            className="px-6 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition"
          >
            Simpan
          </button>
        </form>
      </div>

      {/* Marketplace fee percentages */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 max-w-lg">
        <h2 className="text-lg font-semibold text-gray-800 mb-1">Potongan Marketplace</h2>
        <p className="text-sm text-gray-500 mb-5">
          Perkiraan potongan TikTok Shop / Shopee (biaya admin + layanan + lainnya) dalam persen dari harga jual. Dipakai untuk
          mengisi otomatis kolom &quot;Potongan marketplace&quot; saat mencatat pesanan; angkanya tetap bisa diubah per
          pesanan sesuai rincian di aplikasi seller.
        </p>
        <form action={updatePlatformFeeRates} className="space-y-4">
          {(
            [
              ["tiktok", "TikTok Shop", feeRates.tiktok],
              ["shopee", "Shopee", feeRates.shopee],
            ] as const
          ).map(([name, label, value]) => (
            <div key={name}>
              <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
              <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-green-500 w-40">
                <input
                  name={name}
                  type="number"
                  defaultValue={value}
                  min={0}
                  max={100}
                  step={0.1}
                  className="flex-1 min-w-0 px-3 py-2 text-sm focus:outline-none"
                />
                <span className="bg-gray-50 px-3 py-2 text-sm text-gray-500 border-l border-gray-300 select-none">%</span>
              </div>
            </div>
          ))}
          <button
            type="submit"
            className="px-6 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition"
          >
            Simpan
          </button>
        </form>
      </div>
    </div>
  );
}
