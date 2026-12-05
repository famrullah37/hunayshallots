import { getUsdRate, updateUsdRate } from "@/actions/settings";
import { getPlatformFeeRates, updatePlatformFeeRates } from "@/actions/costs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengaturan | Hunay Admin" };

export default async function SettingsPage() {
  const [{ rate: usdRate, updatedAt }, feeRates] = await Promise.all([getUsdRate(), getPlatformFeeRates()]);

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold text-gray-900">Pengaturan</h1>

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
