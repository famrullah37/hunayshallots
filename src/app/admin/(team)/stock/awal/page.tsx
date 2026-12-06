import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { deleteOpening, getOpeningSheet, getOpenings, type OpeningItem } from "@/actions/opening";
import OpeningForm from "@/components/admin/OpeningForm";
import DeleteButton from "@/components/admin/DeleteButton";
import { formatIDR } from "@/lib/currency";
import { formatQty } from "@/lib/materials";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stok Awal | Hunay Admin" };

const SCOPES = [
  { value: "produk", label: "Produk Jadi" },
  { value: "kemasan", label: "Kemasan" },
  { value: "bahan_baku", label: "Bahan Baku" },
  { value: "hasil_produksi", label: "Hasil Produksi" },
] as const;
const label = (scope: string) => SCOPES.find((s) => s.value === scope)?.label ?? scope;

export default async function OpeningStockPage({ searchParams }: { searchParams: Promise<{ jenis?: string }> }) {
  await requireAdmin();
  const { jenis } = await searchParams;
  const scope = SCOPES.find((s) => s.value === jenis)?.value ?? "produk";
  const [rows, history] = await Promise.all([getOpeningSheet(scope), getOpenings()]);
  const done = history.filter((h) => h.scope === scope);

  return (
    <div>
      <Link href="/admin/stock" className="text-sm text-green-700 hover:underline">
        ← Stok
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Stok Awal</h1>
      <p className="text-sm text-gray-500 mb-4">
        Untuk barang yang <strong>sudah ada sebelum</strong> mulai memakai aplikasi. Isi jumlah dan harga per satuan (harga beli
        atau HPP). Stok bertambah, kas <strong>tidak</strong> berubah, dan nilainya masuk Neraca sebagai Modal awal (persediaan).
        Pembelian baru tetap dicatat di Kas.
      </p>

      <nav className="flex flex-wrap gap-1 mb-4 rounded-lg bg-gray-100 p-1 w-fit text-sm font-semibold" aria-label="Jenis stok">
        {SCOPES.map((s) => (
          <Link
            key={s.value}
            href={s.value === "produk" ? "/admin/stock/awal" : `/admin/stock/awal?jenis=${s.value}`}
            aria-current={scope === s.value ? "page" : undefined}
            className={`rounded-md px-4 py-1.5 ${scope === s.value ? "bg-white text-green-800 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      {done.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Stok awal {label(scope)} sudah pernah diisi ({formatWibDate(toWibDate(done[0].date))}). Mengisi lagi akan{" "}
          <strong>menambah</strong> stok. Untuk koreksi jumlah, pakai{" "}
          <Link href={`/admin/stock/opname${scope === "produk" ? "" : `?jenis=${scope}`}`} className="underline">
            Stock Opname
          </Link>
          .
        </div>
      )}

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-8">
          Belum ada barang {label(scope).toLowerCase()}.{" "}
          {scope === "produk" ? (
            <Link href="/admin/products/new" className="text-green-700 underline">
              Tambah produk
            </Link>
          ) : (
            <Link href={`/admin/stock?tab=${scope}`} className="text-green-700 underline">
              Tambah di menu Stok
            </Link>
          )}
        </div>
      ) : (
        <div className="mb-8">
          <OpeningForm key={scope} scope={scope} rows={rows} />
        </div>
      )}

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat stok awal</h2>
      {history.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Belum ada.</div>
      ) : (
        <div className="space-y-2">
          {history.map((h) => (
            <details key={h.id} className="bg-white rounded-xl border border-gray-200">
              <summary className="cursor-pointer list-none p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <span className="font-semibold text-gray-900">
                    {formatWibDate(toWibDate(h.date))} · {label(h.scope)}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {(h.items as OpeningItem[]).length} barang{h.createdBy ? ` · oleh ${h.createdBy}` : ""}
                    {h.note ? ` · ${h.note}` : ""}
                  </span>
                </span>
                <span className="font-semibold text-gray-900">{formatIDR(h.totalValue)}</span>
              </summary>
              <div className="border-t border-gray-100 p-4">
                <ul className="space-y-0.5 text-xs text-gray-600">
                  {(h.items as OpeningItem[]).map((i) => (
                    <li key={i.id} className="flex justify-between gap-3">
                      <span>
                        {i.name}: {formatQty(i.quantity)} {i.unit} × {formatIDR(i.unitCost)}
                      </span>
                      <span>{formatIDR(Math.round(i.quantity * i.unitCost))}</span>
                    </li>
                  ))}
                </ul>
                <DeleteButton
                  action={deleteOpening.bind(null, h.id)}
                  confirmMessage="Batalkan stok awal ini? Stok yang ditambahkan akan dikurangi lagi."
                  className="mt-3 text-xs text-red-600 hover:underline"
                >
                  Batalkan
                </DeleteButton>
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
