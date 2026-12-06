import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { deleteOpname, getOpnameSheet, getOpnames, type OpnameItem, type OpnameScope } from "@/actions/opname";
import OpnameForm from "@/components/admin/OpnameForm";
import DeleteButton from "@/components/admin/DeleteButton";
import { formatIDR } from "@/lib/currency";
import { formatQty } from "@/lib/materials";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stock Opname | Hunay Admin" };

const SCOPES: { value: OpnameScope; label: string }[] = [
  { value: "produk", label: "Produk Jadi" },
  { value: "kemasan", label: "Kemasan" },
  { value: "bahan_baku", label: "Bahan Baku" },
  { value: "hasil_produksi", label: "Hasil Produksi" },
];
const label = (scope: string) => SCOPES.find((s) => s.value === scope)?.label ?? scope;

export default async function OpnamePage({ searchParams }: { searchParams: Promise<{ jenis?: string }> }) {
  const user = await requirePermission("editStock");
  const isAdmin = user.role === "admin";
  const { jenis } = await searchParams;
  const scope = SCOPES.find((s) => s.value === jenis)?.value ?? "produk";
  const [rows, history] = await Promise.all([getOpnameSheet(scope), getOpnames()]);

  return (
    <div>
      <Link href="/admin/stock" className="text-sm text-green-700 hover:underline">
        ← Stok
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Stock Opname</h1>
      <p className="text-sm text-gray-500 mb-4">
        Hitung fisik barang di gudang, isi jumlahnya, lalu simpan. Stok di sistem disesuaikan dengan hasil hitung, dan selisihnya
        tercatat di riwayat{isAdmin ? " serta masuk Laba Rugi sebagai \"Selisih stok opname\"" : ""}.
      </p>

      <nav className="flex flex-wrap gap-1 mb-4 rounded-lg bg-gray-100 p-1 w-fit text-sm font-semibold" aria-label="Jenis stok">
        {SCOPES.map((s) => (
          <Link
            key={s.value}
            href={s.value === "produk" ? "/admin/stock/opname" : `/admin/stock/opname?jenis=${s.value}`}
            aria-current={scope === s.value ? "page" : undefined}
            className={`rounded-md px-4 py-1.5 ${scope === s.value ? "bg-white text-green-800 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-8">Belum ada barang {label(scope).toLowerCase()}.</div>
      ) : (
        <div className="mb-8">
          {/* Keyed by scope so switching tabs starts a clean sheet. */}
          <OpnameForm key={scope} scope={scope} rows={rows} />
        </div>
      )}

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat opname</h2>
      {history.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Belum ada stock opname.</div>
      ) : (
        <div className="space-y-2">
          {history.map((h) => {
            const items = h.items as OpnameItem[];
            const off = items.filter((i) => i.diff !== 0);
            return (
              <details key={h.id} className="bg-white rounded-xl border border-gray-200">
                <summary className="cursor-pointer list-none p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-semibold text-gray-900">
                      {formatWibDate(toWibDate(h.date))} · {label(h.scope)}
                    </span>
                    <span className="block text-xs text-gray-500">
                      {items.length} dihitung · {off.length ? `${off.length} selisih` : "semua cocok"}
                      {h.createdBy ? ` · oleh ${h.createdBy}` : ""}
                      {h.note ? ` · ${h.note}` : ""}
                    </span>
                  </span>
                  {h.totalValue !== null && h.totalValue !== 0 && (
                    <span className={`font-semibold ${h.totalValue < 0 ? "text-red-600" : "text-blue-700"}`}>
                      {h.totalValue < 0 ? "−" : "+"}
                      {formatIDR(Math.abs(h.totalValue))}
                    </span>
                  )}
                </summary>
                <div className="border-t border-gray-100 p-4 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-gray-500 text-left">
                      <tr>
                        <th className="py-1 font-medium">Barang</th>
                        <th className="py-1 font-medium text-right">Sistem</th>
                        <th className="py-1 font-medium text-right">Fisik</th>
                        <th className="py-1 font-medium text-right">Selisih</th>
                        {isAdmin && <th className="py-1 font-medium text-right">Nilai</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((i) => (
                        <tr key={i.id} className={i.diff < 0 ? "text-red-700" : i.diff > 0 ? "text-blue-700" : "text-gray-600"}>
                          <td className="py-0.5">
                            {i.name}
                            {i.note && <span className="block text-gray-500">📝 {i.note}</span>}
                          </td>
                          <td className="py-0.5 text-right">{formatQty(i.system)}</td>
                          <td className="py-0.5 text-right">{formatQty(i.counted)}</td>
                          <td className="py-0.5 text-right">
                            {i.diff > 0 ? "+" : ""}
                            {formatQty(i.diff)} {i.unit}
                          </td>
                          {isAdmin && (
                            <td className="py-0.5 text-right">
                              {i.diff === 0 ? "" : i.unitValue === null ? "belum ada harga" : formatIDR(Math.round(i.diff * i.unitValue))}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {isAdmin && (
                    <DeleteButton
                      action={deleteOpname.bind(null, h.id)}
                      confirmMessage="Batalkan stock opname ini? Stok dikembalikan seperti sebelum opname."
                      className="mt-3 text-xs text-red-600 hover:underline"
                    >
                      Batalkan opname
                    </DeleteButton>
                  )}
                </div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
