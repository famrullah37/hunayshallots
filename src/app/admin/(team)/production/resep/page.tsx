import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { getComponents, getRecipes, saveRecipe } from "@/actions/production";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { MATERIAL_KINDS, formatQty, smallUnit } from "@/lib/materials";
import { PAKET_CATEGORY, isPaket, packable } from "@/lib/paket";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resep Kemasan | Hunay Admin" };

// Packing uses production output, packaging and bumbu marked "dipakai saat kemas". Other raw
// materials (onion, oil) are used up at Catat Goreng, so they are not offered here: a recipe
// with them would take them twice. A box may also hold paket satuan (category "paket").
const KIND_ORDER = ["hasil_produksi", "kemasan", "bahan_baku"];

export default async function RecipePage() {
  const user = await requirePermission("viewProduction");
  const canEdit = can(user.role, "manageMaterials");
  const [recipes, components, materials, products] = await Promise.all([
    getRecipes(),
    getComponents(),
    prisma.material.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    // Same products as the PO form: packed here (website, POS, or a paket satuan), not
    // bought-in trading goods.
    prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }, { category: PAKET_CATEGORY }], NOT: { category: "dagangan" } },
      select: { id: true, nameId: true, weight: true, grossWeight: true, category: true, flavored: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    }),
  ]);
  const sorted = [...materials].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const offered = sorted.filter(packable);
  const packs = products.filter((p) => isPaket(p.category));
  const packById = new Map(packs.map((p) => [p.id, p]));
  const kindLabel = (k: string) => MATERIAL_KINDS.find((x) => x.value === k)?.label ?? k;

  return (
    <div>
      <Link href="/admin/production" className="text-sm text-green-700 hover:underline">
        ← Produksi
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Resep kemasan per pcs</h1>
      <p className="text-sm text-gray-500 mb-6">
        Isi berapa yang dipakai untuk mengemas <strong>1 pcs</strong> setiap produk, mis. 0,25 kg bawang goreng curah + 1 pouch +
        1 stiker. Saat PO Produksi selesai, jumlah ini × pcs yang jadi dikurangi dari stok. Kosongkan yang tidak dipakai.
      </p>

      {materials.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">
          Belum ada bahan / kemasan. Tambahkan dulu di{" "}
          <Link href="/admin/stock?tab=kemasan" className="text-green-700 underline">
            Stok
          </Link>
          .
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {products.map((p) => {
            const recipe = new Map((recipes.get(p.id) ?? []).map((r) => [r.materialId, r.quantity]));
            const used = sorted.filter((m) => recipe.has(m.id));
            const parts = (components.get(p.id) ?? []).filter((c) => packById.has(c.componentId));
            const paket = isPaket(p.category);
            // What goes inside (onion, bumbu, paket satuan) in grams, against the product's net weight.
            const contentGrams =
              used
                .filter((m) => m.kind !== "kemasan" && smallUnit(m.unit).unit === "gr")
                .reduce((sum, m) => sum + recipe.get(m.id)! * smallUnit(m.unit).factor, 0) +
              parts.reduce((sum, c) => sum + (packById.get(c.componentId)!.weight || 0) * c.quantity, 0);
            const weightOff = contentGrams > 0 && p.weight > 0 && Math.abs(contentGrams - p.weight) > 0.5;
            const rawUsed = used.filter((m) => !packable(m));
            const empty = used.length === 0 && parts.length === 0;
            // Flavoured products must take their bumbu (raw material used while packing).
            const noBumbu = !!p.flavored && !used.some((m) => m.kind === "bahan_baku" && m.usedInPacking);
            return (
              <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-gray-900">{p.nameId}</h2>
                  {paket && (
                    <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">Paket satuan</span>
                  )}
                  {empty && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                      Belum ada resep
                    </span>
                  )}
                </div>
                {p.weight > 0 && (
                  <p className="text-xs text-gray-400 mb-2">
                    Isi {p.weight} gr
                    {p.grossWeight ? ` · dengan kemasan ${p.grossWeight} gr (kemasan ${p.grossWeight - p.weight} gr)` : ""}
                  </p>
                )}

                {(used.length > 0 || parts.length > 0) && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {used.map((m) => (
                      <li key={m.id} className="flex flex-wrap items-baseline gap-x-2">
                        <span className="w-24 text-right font-semibold tabular-nums text-gray-900">
                          {formatQty(recipe.get(m.id)! * smallUnit(m.unit).factor)} {smallUnit(m.unit).unit}
                        </span>
                        <span className="text-gray-900">{m.name}</span>
                        <span className="text-xs text-gray-400">{kindLabel(m.kind)}</span>
                      </li>
                    ))}
                    {parts.map((c) => (
                      <li key={c.componentId} className="flex flex-wrap items-baseline gap-x-2">
                        <span className="w-24 text-right font-semibold tabular-nums text-gray-900">{c.quantity} pcs</span>
                        <span className="text-gray-900">{packById.get(c.componentId)!.nameId}</span>
                        <span className="text-xs text-gray-400">Paket satuan</span>
                      </li>
                    ))}
                  </ul>
                )}
                {weightOff && (
                  <p className="mt-2 text-xs text-amber-700">
                    ⚠ Isi di resep {formatQty(contentGrams)} gr, isi produk {p.weight} gr. Periksa resep atau berat produk.
                  </p>
                )}
                {noBumbu && (
                  <p className="mt-2 text-xs font-medium text-red-700">
                    ⚠ Produk berasa: bumbu belum diisi. PO produk ini tidak bisa diselesaikan sampai bumbunya ada di resep.
                  </p>
                )}
                {rawUsed.length > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    ⚠ {rawUsed.map((m) => m.name).join(", ")} adalah bahan baku dan sudah dipotong saat Catat Goreng.
                    {canEdit ? " Klik Ubah resep lalu Simpan resep untuk menghapusnya dari resep." : ""}
                  </p>
                )}

                {canEdit ? (
                  <details open={empty} className="mt-3">
                    <summary className="cursor-pointer text-sm text-green-700 hover:underline">
                      {empty ? "Isi resep" : "Ubah resep"}
                    </summary>
                    <ActionForm action={saveRecipe.bind(null, p.id)} className="mt-2 space-y-2">
                      {offered.map((m) => {
                        // Typed per piece in the smallest unit: 100 gr, not 0,1 kg.
                        const small = smallUnit(m.unit);
                        const per = recipe.get(m.id);
                        return (
                          <label key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                            <input type="hidden" name="materialId" value={m.id} />
                            <input
                              name="quantity"
                              type="number"
                              step="any"
                              min={0}
                              defaultValue={per ? Math.round(per * small.factor * 1000) / 1000 : ""}
                              className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                              aria-label={`${m.name} per pcs dalam ${small.unit}`}
                            />
                            <span className="w-12 text-gray-500">{small.unit}</span>
                            <span className="text-gray-900">{m.name}</span>
                            <span className="text-xs text-gray-400">{kindLabel(m.kind)}</span>
                            {per && small.factor > 1 && (
                              <span className="basis-full pl-[6.5rem] text-xs text-green-700">
                                1 {m.unit} → {formatQty(1 / per)} pcs
                              </span>
                            )}
                          </label>
                        );
                      })}
                      {!paket && packs.length > 0 && (
                        <div className="border-t border-gray-100 pt-2">
                          <p className="text-xs font-medium text-gray-500 mb-1">Paket satuan di dalamnya (pcs per 1 pcs produk ini)</p>
                          {packs.map((pk) => (
                            <label key={pk.id} className="flex flex-wrap items-center gap-2 text-sm py-0.5">
                              <input type="hidden" name="componentId" value={pk.id} />
                              <input
                                name="componentQty"
                                type="number"
                                step={1}
                                min={0}
                                defaultValue={parts.find((c) => c.componentId === pk.id)?.quantity ?? ""}
                                className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                                aria-label={`${pk.nameId} per pcs`}
                              />
                              <span className="w-12 text-gray-500">pcs</span>
                              <span className="text-gray-900">{pk.nameId}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      <SubmitButton className="mt-2 px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
                        Simpan resep
                      </SubmitButton>
                    </ActionForm>
                  </details>
                ) : (
                  empty && <p className="mt-2 text-sm text-gray-400">Belum diisi.</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
