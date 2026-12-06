import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { getRecipes, saveRecipe } from "@/actions/production";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { MATERIAL_KINDS, formatQty } from "@/lib/materials";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resep Kemasan | Hunay Admin" };

// Packing uses production output and packaging; raw materials are listed last for odd cases.
const KIND_ORDER = ["hasil_produksi", "kemasan", "bahan_baku"];

export default async function RecipePage() {
  const user = await requirePermission("viewProduction");
  const canEdit = can(user.role, "manageMaterials");
  const [recipes, materials, products] = await Promise.all([
    getRecipes(),
    prisma.material.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.product.findMany({
      where: { isActive: true },
      select: { id: true, nameId: true, weight: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    }),
  ]);
  const sorted = [...materials].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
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
            return (
              <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-5">
                <h2 className="font-semibold text-gray-900">{p.nameId}</h2>
                {p.weight > 0 && <p className="text-xs text-gray-400 mb-2">Berat {p.weight} g</p>}
                {canEdit ? (
                  <ActionForm action={saveRecipe.bind(null, p.id)} className="mt-2 space-y-2">
                    {sorted.map((m) => (
                      <label key={m.id} className="flex items-center gap-2 text-sm">
                        <input type="hidden" name="materialId" value={m.id} />
                        <input
                          name="quantity"
                          type="number"
                          step="any"
                          min={0}
                          defaultValue={recipe.get(m.id) ?? ""}
                          className="w-24 border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                          aria-label={`${m.name} per pcs`}
                        />
                        <span className="w-12 text-gray-500">{m.unit}</span>
                        <span className="text-gray-900">{m.name}</span>
                        <span className="text-xs text-gray-400">{kindLabel(m.kind)}</span>
                      </label>
                    ))}
                    <SubmitButton className="mt-2 px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
                      Simpan resep
                    </SubmitButton>
                  </ActionForm>
                ) : recipe.size === 0 ? (
                  <p className="mt-2 text-sm text-gray-400">Belum diisi.</p>
                ) : (
                  <ul className="mt-2 text-sm text-gray-700 space-y-0.5">
                    {sorted
                      .filter((m) => recipe.has(m.id))
                      .map((m) => (
                        <li key={m.id}>
                          {formatQty(recipe.get(m.id)!)} {m.unit} {m.name}
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
