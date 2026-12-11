import { requireAdmin } from "@/actions/auth";
import { getVouchers, saveVoucher, setVoucherActive } from "@/actions/vouchers";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { prisma } from "@/lib/prisma";
import { toWibDate } from "@/lib/period";
import { VOUCHER_TYPES, voucherLabel } from "@/lib/voucher";
import { toRule } from "@/lib/voucher-server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Voucher | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";

/** POS vouchers: create, switch on/off, see how often each was used and how much it cost. */
export default async function VoucherPage() {
  await requireAdmin();
  const [vouchers, usage] = await Promise.all([
    getVouchers(),
    prisma.marketplaceOrder.groupBy({
      by: ["voucherCode"],
      where: { voucherCode: { not: null }, status: { not: "batal" } },
      _sum: { discount: true, total: true },
      _count: true,
    }),
  ]);
  const usageOf = new Map(usage.map((u) => [u.voucherCode, u]));
  const today = toWibDate(new Date());

  const state = (v: (typeof vouchers)[number]) => {
    if (!v.isActive) return { label: "Nonaktif", className: "bg-gray-100 text-gray-500" };
    if (v.endDate && today > v.endDate) return { label: "Berakhir", className: "bg-gray-100 text-gray-500" };
    if (v.startDate && today < v.startDate) return { label: "Belum mulai", className: "bg-blue-100 text-blue-700" };
    if (v.quota !== null && v.used >= v.quota) return { label: "Kuota habis", className: "bg-red-100 text-red-700" };
    return { label: "Berlaku", className: "bg-green-100 text-green-700" };
  };

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Voucher</h1>
      <p className="text-sm text-gray-500 mb-5">
        Kode diskon untuk POS. Kasir mengetik kodenya di layar POS; server mengecek masa berlaku, minimal belanja dan kuota,
        lalu menghitung potongannya. Potongan masuk ke harga jual, jadi laporan penjualan dan laba sudah bersih.
      </p>

      <section className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-3">Buat voucher</h2>
        <ActionForm action={saveVoucher} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Kode *</span>
            <input name="code" required maxLength={20} placeholder="HEMAT10" className={`${input} uppercase`} autoComplete="off" />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Jenis *</span>
            <select name="type" className={input} defaultValue="persen">
              {VOUCHER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Nilai * (% atau Rp)</span>
            <input name="value" required inputMode="numeric" placeholder="10 atau 5000" className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Maks. potongan (Rp, untuk %)</span>
            <input name="maxDiscount" inputMode="numeric" placeholder="kosong = tanpa batas" className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Minimal belanja (Rp)</span>
            <input name="minPurchase" inputMode="numeric" placeholder="0" className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Kuota pemakaian</span>
            <input name="quota" inputMode="numeric" placeholder="kosong = tanpa batas" className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Mulai</span>
            <input name="startDate" type="date" className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Sampai</span>
            <input name="endDate" type="date" className={input} />
          </label>
          <label className="text-sm sm:col-span-2 lg:col-span-3">
            <span className="block text-gray-600 mb-1">Catatan</span>
            <input name="note" maxLength={200} placeholder="mis. promo Ramadan, untuk reseller" className={input} />
          </label>
          <div className="flex items-end">
            <SubmitButton className="w-full bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm transition disabled:opacity-60">
              Simpan voucher
            </SubmitButton>
          </div>
        </ActionForm>
        <p className="mt-2 text-xs text-gray-500">Kode tidak bisa diubah setelah dibuat. Voucher yang tidak dipakai lagi cukup dinonaktifkan.</p>
      </section>

      {vouchers.length === 0 ? (
        <p className="text-gray-500">Belum ada voucher.</p>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">Kode</th>
                <th className="px-4 py-2 font-medium">Potongan</th>
                <th className="px-4 py-2 font-medium">Berlaku</th>
                <th className="px-4 py-2 font-medium text-right">Dipakai</th>
                <th className="px-4 py-2 font-medium text-right">Total potongan</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {vouchers.map((v) => {
                const st = state(v);
                const u = usageOf.get(v.code);
                return (
                  <tr key={v.id} className={v.isActive ? "" : "text-gray-400"}>
                    <td className="px-4 py-2">
                      <span className="font-mono font-semibold">{v.code}</span>
                      {v.note && <span className="block text-xs text-gray-400">{v.note}</span>}
                    </td>
                    <td className="px-4 py-2">{voucherLabel(toRule(v))}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-600">
                      {v.startDate || v.endDate ? `${v.startDate ?? "…"} s/d ${v.endDate ?? "…"}` : "kapan saja"}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {v.used}
                      {v.quota !== null && <span className="text-gray-400"> / {v.quota}</span>}×
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {u?._sum.discount ? rupiah(u._sum.discount) : "-"}
                      {u?._sum.total ? <span className="block text-xs text-gray-400">penjualan {rupiah(u._sum.total)}</span> : null}
                    </td>
                    <td className="px-4 py-2">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${st.className}`}>{st.label}</span>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <form action={setVoucherActive.bind(null, v.id, !v.isActive)}>
                        <button className="whitespace-nowrap rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50">
                          {v.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
