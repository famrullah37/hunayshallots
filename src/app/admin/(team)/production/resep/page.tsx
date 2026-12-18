import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { getRecipes, saveRecipe } from "@/actions/production";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { MATERIAL_KINDS, formatQty, smallUnit } from "@/lib/materials";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resep Kemasan | Hunay Admin" };

// Packing uses production output and packaging. Raw materials (onion, oil) are used up at
// Catat Goreng, so they are not offered here: a recipe with them would take them twice.
const KIND_ORDER = ["hasil_produksi", "kemasan", "bahan_baku"];

export default async function RecipePage() {
  const user = await requirePermission("viewProduction");
  const canEdit = can(user.role, "manageMaterials");
  const [recipes, materials, products] = await Promise.all([
    getRecipes(),
    prisma.material.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    // Same products as the PO form: packed here (website or POS), not bought-in trading goods.
    prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }], NOT: { category: "dagangan" } },
      select: { id: true, nameId: true, weight: true, grossWeight: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    }),
  ]);
  const sorted = [...materials].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const packable = sorted.filter((m) => m.kind !== "bahan_baku");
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
            // Fried onion in the recipe (grams) against the product's net weight.
            const curahGrams = used
              .filter((m) => m.kind === "hasil_produksi" && smallUnit(m.unit).unit === "gr")
              .reduce((sum, m) => sum + recipe.get(m.id)! * smallUnit(m.unit).factor, 0);
            const weightOff = curahGrams > 0 && p.weight > 0 && Math.abs(curahGrams - p.weight) > 0.5;
            const rawUsed = used.filter((m) => m.kind === "bahan_baku");
            return (
              <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-gray-900">{p.nameId}</h2>
                  {used.length === 0 && (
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

                {used.length > 0 && (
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
                  </ul>
                )}
                {weightOff && (
                  <p className="mt-2 text-xs text-amber-700">
                    ⚠ Bawang goreng di resep {formatQty(curahGrams)} gr, isi produk {p.weight} gr. Periksa resep atau berat produk.
                  </p>
                )}
                {rawUsed.length > 0 && (
                  <p className="mt-2 text-xs text-amber-700">
                    ⚠ {rawUsed.map((m) => m.name).join(", ")} adalah bahan baku dan sudah dipotong saat Catat Goreng.
                    {canEdit ? " Klik Ubah resep lalu Simpan resep untuk menghapusnya dari resep." : ""}
                  </p>
                )}

                {canEdit ? (
                  <details open={used.length === 0} className="mt-3">
                    <summary className="cursor-pointer text-sm text-green-700 hover:underline">
                      {used.length === 0 ? "Isi resep" : "Ubah resep"}
                    </summary>
                    <ActionForm action={saveRecipe.bind(null, p.id)} className="mt-2 space-y-2">
                      {packable.map((m) => {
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
                      <SubmitButton className="mt-2 px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
                        Simpan resep
                      </SubmitButton>
                    </ActionForm>
                  </details>
                ) : (
                  used.length === 0 && <p className="mt-2 text-sm text-gray-400">Belum diisi.</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
