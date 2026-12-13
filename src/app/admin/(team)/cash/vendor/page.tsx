import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";
import { getVendors, saveVendor, setVendorActive, type VendorRow } from "@/actions/vendors";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { formatIDR } from "@/lib/currency";
import { isCashOnlyVendor } from "@/lib/vendor";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Data Vendor | Hunay Admin" };

const field = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const label = "block text-xs font-medium text-gray-500 mb-1";

/** WhatsApp link from an Indonesian number (08… → 628…). */
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "62")}`;

export default async function VendorsPage() {
  // Finance keeps the vendor list; the director only reads it.
  const user = await requirePermission("viewFinance");
  const canEdit = can(user.role, "manageFinance");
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
                  {!v.bankAccount &&
                    (isCashOnlyVendor(v.paymentTerms) ? (
                      <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">💵 Tunai</span>
                    ) : (
                      <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">⚠ Rekening belum diisi</span>
                    ))}
                  <span className="block text-sm text-gray-500">
                    {[v.contactPerson && `PJ ${v.contactPerson}`, v.phone, v.supplies || v.items.join(", "), v.paymentTerms].filter(Boolean).join(" · ") || "Belum ada detail"}
                  </span>
                </span>
                <span className="text-right text-sm">
                  <span className="block font-semibold text-gray-900">{formatIDR(v.total)}</span>
                  <span className="block text-xs text-gray-500">
                    {v.purchases} nota{v.lastDate ? ` · terakhir ${formatWibDate(toWibDate(v.lastDate))}` : ""}
                  </span>
                </span>
              </summary>
              <div className="border-t border-gray-100 p-4">
                {v.phone && (
                  <a href={waLink(v.phone)} target="_blank" rel="noopener noreferrer" className="mb-3 inline-block text-sm text-green-700 hover:underline">
                    Chat WhatsApp →
                  </a>
                )}
                {(v.bankAccount || v.address) && (
                  <p className="mb-3 text-sm text-gray-600">
                    {v.bankAccount && (
                      <span className="mr-4">
                        Rekening: <strong className="font-mono">{[v.bankName, v.bankAccount].filter(Boolean).join(" ")}</strong>
                        {v.bankHolder ? ` a.n. ${v.bankHolder}` : ""}
                      </span>
                    )}
                    {v.address && <span>Alamat: {v.address}</span>}
                  </p>
                )}
                <h3 className="text-sm font-semibold text-gray-800 mb-2">Riwayat pembelian</h3>
                {v.receipts.length === 0 ? (
                  <p className="mb-4 text-sm text-gray-400">Belum ada pembelian tercatat.</p>
                ) : (
                  <div className="mb-5 overflow-x-auto rounded-lg border border-gray-200">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 text-gray-600 text-left">
                        <tr>
                          <th className="px-3 py-2 font-medium whitespace-nowrap">Tanggal</th>
                          <th className="px-3 py-2 font-medium">Nota</th>
                          <th className="px-3 py-2 font-medium">Barang / biaya</th>
                          <th className="px-3 py-2 font-medium text-right">Jumlah × harga</th>
                          <th className="px-3 py-2 font-medium text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {v.receipts.map((r) =>
                          r.lines.map((l, i) => (
                            <tr key={`${r.date}-${r.ref}-${i}`} className={i === 0 ? "border-t-2 border-gray-200" : ""}>
                              {i === 0 && (
                                <>
                                  <td rowSpan={r.lines.length} className="px-3 py-2 align-top whitespace-nowrap text-gray-600">
                                    {formatWibDate(r.date)}
                                  </td>
                                  <td rowSpan={r.lines.length} className="px-3 py-2 align-top text-gray-600">
                                    {r.ref ?? "—"}
                                    {r.tempo && (
                                      <Link href="/admin/hutang" className="ml-1 text-xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                        tempo
                                      </Link>
                                    )}
                                    {r.lines.length > 1 && <span className="block text-xs font-semibold text-gray-900">{formatIDR(r.total)}</span>}
                                  </td>
                                </>
                              )}
                              <td className="px-3 py-2 text-gray-900">
                                {l.item}
                                <span className="block text-xs text-gray-400">{l.category}</span>
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap text-gray-600">
                                {l.quantity != null && l.unitPrice != null
                                  ? `${l.quantity.toLocaleString("id-ID")} ${l.unit ?? ""} × ${formatIDR(l.unitPrice)}`
                                  : "—"}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">{formatIDR(l.amount)}</td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
                {canEdit && (
                <>
                <details className="mb-2">
                  <summary className="cursor-pointer text-sm font-semibold text-green-700">Ubah data vendor</summary>
                  <div className="mt-3">
                    <VendorForm vendor={v} />
                  </div>
                </details>
                <form action={setVendorActive.bind(null, v.id, !v.isActive)} className="mt-3">
                  <button type="submit" className="text-xs text-gray-500 hover:underline">
                    {v.isActive ? "Nonaktifkan (tidak muncul di saran Kas; riwayat tetap ada)" : "Aktifkan lagi"}
                  </button>
                </form>
                </>
                )}
              </div>
            </details>
          ))}
        </div>
      )}

      {canEdit && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="font-semibold text-gray-900 mb-3">Tambah vendor</h2>
          <VendorForm />
        </div>
      )}
    </div>
  );
}

function VendorForm({ vendor }: { vendor?: VendorRow }) {
  return (
    <ActionForm action={saveVendor} className="space-y-3">
      {vendor && <input type="hidden" name="id" value={vendor.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>Nama usaha / perusahaan</span>
          <input name="name" required maxLength={100} defaultValue={vendor?.name} placeholder="mis. UD Makmur Jaya" className={field} />
        </label>
        <label>
          <span className={label}>Penanggung jawab (PJ)</span>
          <input name="contactPerson" maxLength={100} defaultValue={vendor?.contactPerson ?? ""} placeholder="mis. Pak Slamet" className={field} />
        </label>
        <label>
          <span className={label}>No. HP / WhatsApp</span>
          <input name="phone" type="tel" maxLength={30} defaultValue={vendor?.phone ?? ""} placeholder="08…" className={field} />
        </label>
        <label>
          <span className={label}>Menjual apa</span>
          <input name="supplies" maxLength={200} defaultValue={vendor?.supplies ?? ""} placeholder="mis. bawang merah, bawang putih" className={field} />
        </label>
        <label className="sm:col-span-2">
          <span className={label}>Alamat</span>
          <input name="address" maxLength={200} defaultValue={vendor?.address ?? ""} placeholder="mis. Pasar Dringu, Probolinggo" className={field} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label>
          <span className={label}>Bank *</span>
          <input name="bankName" maxLength={60} defaultValue={vendor?.bankName ?? ""} placeholder="mis. BRI" className={field} />
        </label>
        <label>
          <span className={label}>No. rekening *</span>
          <input name="bankAccount" inputMode="numeric" maxLength={30} defaultValue={vendor?.bankAccount ?? ""} placeholder="angka saja" className={field} />
        </label>
        <label>
          <span className={label}>Atas nama *</span>
          <input name="bankHolder" maxLength={100} defaultValue={vendor?.bankHolder ?? ""} className={field} />
        </label>
        <label>
          <span className={label}>Syarat bayar</span>
          <span className="block text-xs text-gray-500">* Rekening wajib, kecuali Syarat bayar &quot;Tunai&quot;.</span>
          <input name="paymentTerms" list="vendor-terms" maxLength={100} defaultValue={vendor?.paymentTerms ?? ""} placeholder="mis. Tunai" className={field} />
          <datalist id="vendor-terms">
            <option value="Tunai" />
            <option value="Transfer saat barang datang" />
            <option value="Tempo 7 hari" />
            <option value="Tempo 14 hari" />
            <option value="Tempo 30 hari" />
          </datalist>
        </label>
      </div>
      <label className="block">
        <span className={label}>Catatan (opsional)</span>
        <input name="note" maxLength={300} defaultValue={vendor?.note ?? ""} placeholder="mis. kirim tiap Senin, kualitas bawang bagus" className={field} />
      </label>
      <p className="text-xs text-gray-500">Nama usaha dan no. HP yang sudah dipakai vendor lain ditolak, supaya tidak ada data ganda.</p>
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm transition disabled:opacity-60">
        {vendor ? "Simpan" : "Tambah vendor"}
      </SubmitButton>
    </ActionForm>
  );
}
