import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { getVendors, saveVendor, setVendorActive, type VendorRow } from "@/actions/vendors";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Data Vendor | Hunay Admin" };

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";

/** WhatsApp link from an Indonesian number (08… → 628…). */
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "62")}`;

export default async function VendorsPage() {
  await requireAdmin();
  const vendors = await getVendors();

  return (
    <div>
      <Link href="/admin/cash" className="text-sm text-green-700 hover:underline">
        ← Kas & Arus Kas
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Data Vendor</h1>
      <p className="text-sm text-gray-500 mb-6">
        Pemasok bahan baku, kemasan, dll. Vendor baru juga otomatis masuk ke sini saat pembelian dicatat di Kas.
      </p>

      {vendors.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-6">
          Belum ada vendor. Tambahkan di bawah, atau catat pembelian di Kas.
        </div>
      ) : (
        <div className="space-y-3 mb-6">
          {vendors.map((v) => (
            <details key={v.id} className={`bg-white rounded-xl border border-gray-200 ${v.isActive ? "" : "opacity-60"}`}>
              <summary className="cursor-pointer list-none p-4 flex flex-wrap items-start justify-between gap-3">
                <span>
                  <span className="font-semibold text-gray-900">{v.name}</span>
                  {!v.isActive && <span className="ml-2 text-xs text-gray-400">Nonaktif</span>}
                  <span className="block text-sm text-gray-500">
                    {[v.phone, v.supplies || v.items.join(", "), v.address].filter(Boolean).join(" · ") || "Belum ada detail"}
                  </span>
                </span>
                <span className="text-right text-sm">
                  <span className="block font-semibold text-gray-900">{formatIDR(v.total)}</span>
                  <span className="block text-xs text-gray-500">
                    {v.purchases} pembelian{v.lastDate ? ` · terakhir ${formatWibDate(toWibDate(v.lastDate))}` : ""}
                  </span>
                </span>
              </summary>
              <div className="border-t border-gray-100 p-4">
                {v.phone && (
                  <a href={waLink(v.phone)} target="_blank" rel="noopener noreferrer" className="mb-3 inline-block text-sm text-green-700 hover:underline">
                    Chat WhatsApp →
                  </a>
                )}
                <VendorForm vendor={v} />
                <form action={setVendorActive.bind(null, v.id, !v.isActive)} className="mt-3">
                  <button type="submit" className="text-xs text-gray-500 hover:underline">
                    {v.isActive ? "Nonaktifkan (tidak muncul di saran Kas; riwayat tetap ada)" : "Aktifkan lagi"}
                  </button>
                </form>
              </div>
            </details>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h2 className="font-semibold text-gray-900 mb-3">Tambah vendor</h2>
        <VendorForm />
      </div>
    </div>
  );
}

function VendorForm({ vendor }: { vendor?: VendorRow }) {
  return (
    <ActionForm action={saveVendor} className="space-y-3">
      {vendor && <input type="hidden" name="id" value={vendor.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>Nama vendor</span>
          <input name="name" required maxLength={100} defaultValue={vendor?.name} placeholder="mis. Pak Slamet, Toko Makmur" className={field} />
        </label>
        <label>
          <span className={label}>No. HP / WhatsApp</span>
          <input name="phone" type="tel" maxLength={30} defaultValue={vendor?.phone ?? ""} placeholder="08…" className={field} />
        </label>
        <label>
          <span className={label}>Menjual apa</span>
          <input name="supplies" maxLength={200} defaultValue={vendor?.supplies ?? ""} placeholder="mis. bawang merah, bawang putih" className={field} />
        </label>
        <label>
          <span className={label}>Alamat</span>
          <input name="address" maxLength={200} defaultValue={vendor?.address ?? ""} placeholder="mis. Pasar Dringu" className={field} />
        </label>
      </div>
      <label className="block">
        <span className={label}>Catatan (opsional)</span>
        <input name="note" maxLength={300} defaultValue={vendor?.note ?? ""} placeholder="mis. kirim tiap Senin, bisa tempo 1 minggu" className={field} />
      </label>
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm transition disabled:opacity-60">
        {vendor ? "Simpan" : "Tambah vendor"}
      </SubmitButton>
    </ActionForm>
  );
}
