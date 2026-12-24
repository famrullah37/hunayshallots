import Link from "next/link";
import { getProducts } from "@/lib/catalog";
import { getFifoBatches, getMaterialMovements, getMaterials, saveMaterial, setMaterialActive } from "@/actions/materials";
import { LOW_STOCK } from "@/lib/stock";
import { MATERIAL_KINDS, MOVEMENT_REASONS, formatQty, isMaterialKind, showQty, type MaterialKind } from "@/lib/materials";
import { formatWibDate, toWibDate } from "@/lib/period";
import StockAlert from "@/components/admin/StockAlert";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stok | Hunay Admin" };

const TABS = [{ value: "produk", label: "Produk Jadi" }, ...MATERIAL_KINDS.map((k) => ({ value: k.value, label: k.label }))];

function stockBadge(stock: number, low: number) {
  if (stock <= 0) return { text: "Habis", className: "bg-red-100 text-red-700" };
  if (low > 0 && stock <= low) return { text: "Menipis", className: "bg-amber-100 text-amber-700" };
  return { text: "Aman", className: "bg-green-100 text-green-700" };
}

const input = "border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export default async function AdminStockPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePermission("viewStock");
  const { tab = "produk" } = await searchParams;
  const active = isMaterialKind(tab) ? tab : "produk";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h1 className="text-2xl font-bold text-gray-900">Stok</h1>
        <span className="flex flex-wrap gap-2">
        {user.role === "admin" && (
          <Link
            href={active === "produk" ? "/admin/stock/awal" : `/admin/stock/awal?jenis=${active}`}
            className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Stok Awal
          </Link>
        )}
        {can(user.role, "editStock") && (
          <Link
            href={active === "produk" ? "/admin/stock/opname" : `/admin/stock/opname?jenis=${active}`}
            className="px-4 py-2 rounded-lg border border-green-700 text-sm font-semibold text-green-700 hover:bg-green-50"
          >
            📋 Stock Opname
          </Link>
        )}
        </span>
      </div>
      <nav className="flex flex-wrap gap-1 border-b border-gray-200 mb-4" aria-label="Jenis stok">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "produk" ? "/admin/stock" : `/admin/stock?tab=${t.value}`}
            aria-current={t.value === active ? "page" : undefined}
            className={`-mb-px px-4 py-2 text-sm font-semibold border-b-2 transition ${
              t.value === active ? "border-green-700 text-green-800" : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {active === "produk" ? (
        <ProductStock canEdit={can(user.role, "editStock")} />
      ) : (
        <MaterialStock
          kind={active}
          canEdit={can(user.role, "editStock")}
          canManage={can(user.role, "manageMaterials")}
          // Purchase prices (FIFO batches): for the people who see the books.
          showPrice={can(user.role, "viewFinance")}
        />
      )}
    </div>
  );
}

async function ProductStock({ canEdit }: { canEdit: boolean }) {
  const products = (await getProducts().catch(() => [])).sort((a, b) => a.stock - b.stock);
  return (
    <>
      <p className="text-sm text-gray-500 mb-6">
        Produk yang sudah dikemas dan siap dijual. Satu stok untuk semua kanal: hunayshallots.com, bawanghunay.com, TikTok Shop,
        Shopee, dan penjualan langsung (POS). Stok berkurang otomatis saat pesanan diproses, kembali jika pesanan dibatalkan, dan
        bertambah saat PO Produksi ditandai selesai atau barang dagangan dibeli di Kas. Koreksi jumlah lewat Stock Opname supaya selisihnya tercatat.
      </p>

      <StockAlert products={products} />

      {products.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">Belum ada produk.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Produk</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Stok</th>
                <th className="px-4 py-3 font-medium">Koreksi stok</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {products.map((p) => {
                const badge = stockBadge(p.stock, LOW_STOCK);
                return (
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-gray-900">
                        {p.code && <span className="mr-1.5 font-mono text-xs text-gray-500">{p.code}</span>}
                        {p.nameId}
                      </p>
                      {!p.isActive && <p className="text-xs text-gray-400">Nonaktif</p>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge.className}`}>{badge.text}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-gray-900">{p.stock}</td>
                    <td className="px-4 py-3">
                      {canEdit ? (
                        <Link href="/admin/stock/opname" className="text-xs text-green-700 hover:underline">
                          Hitung fisik → Stock Opname
                        </Link>
                      ) : (
                        <span className="text-xs text-gray-400">Hanya lihat</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const KIND_INTRO: Record<MaterialKind, string> = {
  bahan_baku:
    "Bahan sebelum diolah. Bertambah saat pembelian Bahan baku dicatat di Kas → Pengeluaran (barang baru dibuat oleh admin), berkurang saat dicatat di Produksi → Catat Goreng. FIFO: batch paling lama dipakai dulu.",
  hasil_produksi:
    "Bawang goreng hasil produksi yang belum dikemas, satu barang per grade (Grade A / B / C). Bertambah dari Catat Goreng, berkurang saat PO Produksi (pengemasan) selesai sesuai resep.",
  kemasan:
    "Pouch, toples, stiker, kardus, dll. Hanya bertambah lewat pembelian di Kas (kategori Kemasan, harga & vendor tercatat), berkurang otomatis saat PO Produksi selesai sesuai resep per pcs.",
};

async function MaterialStock({
  kind,
  canEdit,
  canManage,
  showPrice,
}: {
  kind: MaterialKind;
  canEdit: boolean;
  canManage: boolean;
  showPrice: boolean;
}) {
  const info = MATERIAL_KINDS.find((k) => k.value === kind)!;
  const materials = await getMaterials(kind);
  const [movements, batches] = await Promise.all([getMaterialMovements(materials.map((m) => m.id)), getFifoBatches(materials)]);
  const byId = new Map(materials.map((m) => [m.id, m]));
  // Bahan baku / kemasan come in only through a purchase in Kas, so the price and vendor are known.
  const purchased = kind === "bahan_baku" || kind === "kemasan";
  const low = materials.filter((m) => m.isActive && (m.stock <= 0 || (m.minStock > 0 && m.stock <= m.minStock)));

  return (
    <>
      <p className="text-sm text-gray-500 mb-6">{KIND_INTRO[kind]}</p>

      {low.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Perlu dicek / dibeli: {low.map((m) => `${m.name} (${showQty(m.stock, m.unit, kind)})`).join(", ")}
        </div>
      )}

      {materials.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-6">
          Belum ada {info.label.toLowerCase()}. {canManage ? "Tambahkan di bawah." : "Minta admin menambahkannya."}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-6">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Nama</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Stok</th>
                <th className="px-4 py-3 font-medium">Tambah / koreksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {materials.map((m) => {
                const badge = stockBadge(m.stock, m.minStock);
                return (
                  <tr key={m.id} className={m.isActive ? "hover:bg-gray-50" : "opacity-60"}>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-gray-900">
                        {m.code && <span className="mr-1.5 font-mono text-xs text-gray-500">{m.code}</span>}
                        {m.name}
                      </p>
                      <p className="text-xs text-gray-400">
                        {m.minStock > 0 ? `min. ${showQty(m.minStock, m.unit, kind)}` : "tanpa batas minimum"}
                        {m.usedInPacking && " · dipakai saat kemas"}
                        {!m.isActive && " · Nonaktif"}
                      </p>
                      {canManage && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs text-green-700 hover:underline">Ubah</summary>
                          <div className="mt-2 w-72">
                            <MaterialFields action={saveMaterial} kind={kind} material={m} />
                            <form action={setMaterialActive.bind(null, m.id, !m.isActive)} className="mt-2">
                              <button type="submit" className="text-xs text-gray-500 hover:underline">
                                {m.isActive ? "Nonaktifkan (tidak dipakai lagi)" : "Aktifkan lagi"}
                              </button>
                            </form>
                          </div>
                        </details>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${badge.className}`}>{badge.text}</span>
                    </td>
                    <td className="px-4 py-3 align-top text-right font-semibold text-gray-900 whitespace-nowrap">
                      {showQty(m.stock, m.unit, kind)}
                      {(batches.get(m.id)?.length ?? 0) > 1 || batches.get(m.id)?.[0]?.vendor ? (
                        <ol className="mt-1 space-y-0.5 text-left text-xs font-normal text-gray-500">
                          {batches.get(m.id)!.map((b, i) => (
                            <li key={i} className={i === 0 ? "text-amber-700 font-medium" : ""}>
                              {i === 0 ? "▶ pakai dulu: " : ""}
                              {formatWibDate(toWibDate(b.date))} · {showQty(b.remaining, m.unit, kind)}
                              {b.remaining < b.quantity ? ` dari ${showQty(b.quantity, m.unit, kind)}` : ""}
                              {b.vendor ? ` · ${b.vendor}` : ""}
                              {showPrice && b.unitPrice ? ` · Rp ${b.unitPrice.toLocaleString("id-ID")}` : ""}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {canEdit && m.isActive ? (
                        <span className="flex flex-wrap items-center gap-2">
                          {purchased && (
                            <Link href="/admin/cash" className="px-3 py-1 rounded-lg border border-green-700 text-xs font-semibold text-green-700 hover:bg-green-50">
                              + Beli → catat di Kas
                            </Link>
                          )}
                          {kind === "hasil_produksi" && (
                            <Link href="/admin/production#goreng" className="px-3 py-1 rounded-lg border border-green-700 text-xs font-semibold text-green-700 hover:bg-green-50">
                              + Catat Goreng
                            </Link>
                          )}
                          <Link href={`/admin/stock/opname?jenis=${kind}`} className="text-xs text-green-700 hover:underline">
                            Hitung fisik / rusak → Stock Opname
                          </Link>
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">{m.isActive ? "Hanya lihat" : "—"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canManage && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 mb-8 max-w-xl">
          <h2 className="font-semibold text-gray-900 mb-1">Tambah {info.label.toLowerCase()}</h2>
          <p className="text-xs text-gray-500 mb-3">Contoh: {info.hint}</p>
          <MaterialFields action={saveMaterial} kind={kind} />
        </div>
      )}

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat stok</h2>
      {movements.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada perubahan stok.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Barang</th>
                <th className="px-4 py-3 font-medium">Jenis</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                <th className="px-4 py-3 font-medium text-right">Jumlah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {movements.map((mv) => {
                const m = byId.get(mv.materialId);
                return (
                  <tr key={mv.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-600">{formatWibDate(toWibDate(mv.date))}</td>
                    <td className="px-4 py-2 text-gray-900">{m?.name}</td>
                    <td className="px-4 py-2 text-gray-600">{MOVEMENT_REASONS[mv.reason] ?? mv.reason}</td>
                    <td className="px-4 py-2 text-gray-600">{[mv.note, mv.createdBy && `oleh ${mv.createdBy}`].filter(Boolean).join(" · ")}</td>
                    <td className={`px-4 py-2 text-right font-semibold whitespace-nowrap ${mv.quantity < 0 ? "text-red-600" : "text-green-700"}`}>
                      {mv.quantity > 0 ? "+" : ""}
                      {m ? showQty(mv.quantity, m.unit, m.kind) : formatQty(mv.quantity)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function MaterialFields({
  action,
  kind,
  material,
}: {
  action: typeof saveMaterial;
  kind: MaterialKind;
  material?: { id: string; name: string; code: string | null; unit: string; minStock: number; usedInPacking: boolean | null };
}) {
  const info = MATERIAL_KINDS.find((k) => k.value === kind)!;
  const listId = `units-${kind}-${material?.id ?? "new"}`;
  return (
    <ActionForm action={action} className="grid grid-cols-2 gap-2">
      <input type="hidden" name="kind" value={kind} />
      {material && <input type="hidden" name="id" value={material.id} />}
      <label className="col-span-2">
        <span className="block text-xs text-gray-500 mb-1">Kode barang</span>
        <input
          name="code"
          maxLength={20}
          defaultValue={material?.code ?? ""}
          placeholder="kosong = otomatis"
          className={`w-full font-mono uppercase ${input}`}
        />
      </label>
      <label className="col-span-2">
        <span className="block text-xs text-gray-500 mb-1">Nama</span>
        <input name="name" required maxLength={100} defaultValue={material?.name} className={`w-full ${input}`} />
      </label>
      <label>
        <span className="block text-xs text-gray-500 mb-1">Satuan</span>
        <input name="unit" required maxLength={20} list={listId} defaultValue={material?.unit ?? info.units[0]} className={`w-full ${input}`} />
        <datalist id={listId}>
          {info.units.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </label>
      <label>
        <span className="block text-xs text-gray-500 mb-1">Stok minimum</span>
        <input
          name="minStock"
          type="number"
          step="any"
          min={0}
          defaultValue={material?.minStock || ""}
          placeholder="0 = tanpa"
          className={`w-full ${input}`}
        />
      </label>
      {kind === "bahan_baku" && (
        <label className="col-span-2 flex items-start gap-2 text-xs text-gray-600">
          <input type="checkbox" name="usedInPacking" value="1" defaultChecked={!!material?.usedInPacking} className="mt-0.5 accent-green-600" />
          <span>
            <strong>Dipakai saat kemas</strong> (mis. bumbu rasa): muncul di resep kemas, tidak di Catat Goreng. Kosongkan untuk
            bawang, minyak, tepung.
          </span>
        </label>
      )}
      <div className="col-span-2">
        <SubmitButton className="px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
          {material ? "Simpan" : "Tambah"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
