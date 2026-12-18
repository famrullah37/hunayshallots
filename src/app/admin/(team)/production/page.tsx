import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import {
  cancelProductionOrder,
  completeProductionOrder,
  getProductionOrders,
  getComponents,
  getRecipes,
  startProductionOrder,
} from "@/actions/production";
import { deleteFryingBatch, getFryingBatches } from "@/actions/materials";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { FRY_YIELD, formatQty, showQty } from "@/lib/materials";
import { PAKET_CATEGORY, isPaket, usedAtFrying } from "@/lib/paket";
import { addDays, formatWibDate, toWibDate } from "@/lib/period";
import ActionForm from "@/components/admin/ActionForm";
import DeleteButton from "@/components/admin/DeleteButton";
import SubmitButton from "@/components/admin/SubmitButton";
import ProductionOrderForm from "@/components/admin/ProductionOrderForm";
import { getOrderDemand } from "@/actions/demand";
import { createProductionOrder } from "@/actions/production";
import FryingForm from "@/components/admin/FryingForm";

export const dynamic = "force-dynamic";

type StockItem = { id: string; name: string; unit: string; stock: number; minStock: number; kind: string };

/** Stock at a glance for the production team; "dipesan PO" = still needed by open POs. */
function StockCard({
  title,
  tab,
  items,
  reserved,
  extra,
}: {
  title: string;
  tab: string;
  items: StockItem[];
  reserved: Record<string, number>;
  extra?: (m: StockItem) => string | null;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="text-sm font-semibold text-gray-800">{title}</h2>
        <Link href={`/admin/stock?tab=${tab}`} className="text-xs text-green-700 hover:underline">
          detail →
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-gray-400">Belum ada.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((m) => {
            const held = reserved[m.id] ?? 0;
            const low = m.stock <= 0 || (m.minStock > 0 && m.stock <= m.minStock) || m.stock - held < 0;
            const note = [held > 0 && `dipesan PO ${showQty(held, m.unit, m.kind)}, sisa ${showQty(m.stock - held, m.unit, m.kind)}`, extra?.(m)].filter(Boolean).join(" · ");
            return (
              <li key={m.id} className="text-sm">
                <span className="flex justify-between gap-2">
                  <span className="text-gray-700">{m.name}</span>
                  <span className={`font-semibold whitespace-nowrap ${low ? "text-red-600" : "text-gray-900"}`}>
                    {showQty(m.stock, m.unit, m.kind)}
                  </span>
                </span>
                {note && <span className="block text-xs text-gray-500">{note}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
export const metadata = { title: "Produksi | Hunay Admin" };

const STATUS: Record<string, { label: string; className: string }> = {
  baru: { label: "Baru", className: "bg-blue-100 text-blue-700" },
  dikerjakan: { label: "Dikerjakan", className: "bg-amber-100 text-amber-700" },
  selesai: { label: "Selesai", className: "bg-green-100 text-green-700" },
  batal: { label: "Batal", className: "bg-gray-100 text-gray-500" },
};

const input = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";
const btn = "px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-60";

export default async function ProductionPage() {
  const user = await requirePermission("viewProduction");
  const canCreate = can(user.role, "createProductionOrder");
  const canWork = can(user.role, "workProduction");
  const today = toWibDate(new Date());

  const [{ open, closed }, materialRecipes, components, materials, products, batches, demand] = await Promise.all([
    getProductionOrders(),
    getRecipes(),
    getComponents(),
    prisma.material.findMany({ orderBy: { name: "asc" } }),
    // Products that are packed here: on the website or in the POS, or a paket satuan, but not
    // bought-in trading goods.
    prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }, { category: PAKET_CATEGORY }], NOT: { category: "dagangan" } },
      select: { id: true, nameId: true, stock: true, category: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    }),
    getFryingBatches(),
    getOrderDemand(),
  ]);
  // Paket satuan in a box's recipe are checked like materials: id "p:<productId>", in pcs.
  const packMats = products
    .filter((p) => isPaket(p.category))
    .map((p) => ({ id: `p:${p.id}`, name: p.nameId, unit: "pcs", kind: "paket", stock: p.stock }));
  const recipes = new Map<string, { materialId: string; quantity: number }[]>();
  for (const id of new Set([...materialRecipes.keys(), ...components.keys()]))
    recipes.set(id, [
      ...(materialRecipes.get(id) ?? []),
      ...(components.get(id) ?? []).map((c) => ({ materialId: `p:${c.componentId}`, quantity: c.quantity })),
    ]);
  const matById = new Map<string, { name: string; unit: string; kind: string; stock: number }>(
    [...materials, ...packMats].map((m) => [m.id, m]),
  );
  const stockOf = new Map(products.map((p) => [p.id, p.stock]));
  const undoFrom = addDays(today, -7);
  const undoable = closed.filter(
    (po) =>
      po.status === "selesai" &&
      po.doneAt &&
      toWibDate(po.doneAt) >= undoFrom &&
      (stockOf.get(po.productId) ?? Infinity) >= (po.producedQty ?? 0),
  );
  // Stock promised to open POs: it only leaves the stock when the PO is done.
  const reserved: Record<string, number> = {};
  for (const po of open)
    if (po.status === "baru" || po.status === "dikerjakan")
      for (const r of recipes.get(po.productId) ?? []) reserved[r.materialId] = (reserved[r.materialId] ?? 0) + r.quantity * po.quantity;
  // Bumbu added while packing is not weighed at Catat Goreng.
  const rawMaterials = materials.filter((m) => usedAtFrying(m) && m.isActive);
  const outputs = materials.filter((m) => m.kind === "hasil_produksi" && m.isActive);
  // Stock requests from the cashier (and others) waiting for production.
  const stockRequests = can(user.role, "handleStockRequests") ? await prisma.stockRequest.count({ where: { status: "diajukan" } }) : 0;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Produksi</h1>
        <Link href="/admin/production/resep" className="text-sm text-green-700 hover:underline">
          Resep kemasan per pcs →
        </Link>
      </div>
      {stockRequests > 0 && (
        <Link
          href="/admin/stock/permintaan"
          className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100"
        >
          <span>
            📦 <strong>{stockRequests} permintaan stok</strong> dari kasir / tim menunggu diproses
          </span>
          <span className="font-semibold">Lihat →</span>
        </Link>
      )}
      {/* The page is long: jump straight to the part needed. */}
      <nav className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Bagian halaman">
        {demand.length > 0 && (
          <a href="#kebutuhan" className="rounded-full border border-gray-300 bg-white px-3 py-1 text-gray-700 hover:border-green-700">
            Kebutuhan dari pesanan
          </a>
        )}
        {canCreate && (
          <a href="#buat-po" className="rounded-full border border-gray-300 bg-white px-3 py-1 text-gray-700 hover:border-green-700">
            Buat PO
          </a>
        )}
        <a href="#po-berjalan" className="rounded-full border border-gray-300 bg-white px-3 py-1 text-gray-700 hover:border-green-700">
          PO berjalan ({open.length})
        </a>
        <a href="#goreng" className="rounded-full border border-green-700 bg-green-50 px-3 py-1 font-semibold text-green-800 hover:bg-green-100">
          Catat Goreng
        </a>
        <a href="#riwayat-po" className="rounded-full border border-gray-300 bg-white px-3 py-1 text-gray-700 hover:border-green-700">
          Riwayat PO
        </a>
      </nav>
      <p className="text-sm text-gray-500 mb-6">
        Alur: <strong>bahan baku</strong> digoreng menjadi <strong>hasil produksi</strong> (bawang goreng curah) → admin membuat{" "}
        <strong>PO</strong> untuk dikemas → produksi menandai selesai, stok produk jadi bertambah dan hasil produksi + kemasan
        berkurang sesuai resep.
      </p>

      <div className="grid gap-3 md:grid-cols-3 mb-8">
        <StockCard
          title="🧅 Bahan mentah"
          tab="bahan_baku"
          items={rawMaterials}
          reserved={reserved}
          extra={(m) => (m.unit === "kg" && m.stock > 0 ? `≈ ${formatQty(Math.round(m.stock * FRY_YIELD * 1000))} gr goreng` : null)}
        />
        <StockCard title="🍳 Hasil goreng (curah)" tab="hasil_produksi" items={outputs} reserved={reserved} />
        <StockCard
          title="📦 Kemasan"
          tab="kemasan"
          items={materials.filter((m) => m.kind === "kemasan" && m.isActive)}
          reserved={reserved}
        />
      </div>

      {demand.length > 0 && (
        <section id="kebutuhan" className="mb-8 scroll-mt-4">
          <h2 className="text-lg font-semibold text-gray-900 mb-1">Kebutuhan dari pesanan</h2>
          <p className="text-sm text-gray-500 mb-3">
            Pesanan yang sudah masuk tapi belum diproses (Baru / Dikonfirmasi). &quot;Perlu dibuat&quot; = dipesan − stok − PO yang
            sedang berjalan.
          </p>
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600 text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Produk</th>
                  <th className="px-4 py-3 font-medium text-right">Dipesan</th>
                  <th className="px-4 py-3 font-medium text-right">Stok</th>
                  <th className="px-4 py-3 font-medium text-right">PO berjalan</th>
                  <th className="px-4 py-3 font-medium text-right">Perlu dibuat</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {demand.map((d) => (
                  <tr key={d.productId} className={d.shortage > 0 ? "bg-red-50/50" : ""}>
                    <td className="px-4 py-2 text-gray-900">
                      {d.name}
                      <span className="block text-xs text-gray-400">
                        {d.orders} pesanan{d.bought ? " · barang dagangan (dibeli, bukan diproduksi)" : ""}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right">{d.ordered}</td>
                    <td className="px-4 py-2 text-right">{d.stock}</td>
                    <td className="px-4 py-2 text-right">{d.inProduction || "—"}</td>
                    <td className={`px-4 py-2 text-right font-bold ${d.shortage > 0 ? "text-red-600" : "text-green-700"}`}>
                      {d.shortage > 0 ? `${d.shortage} pcs${d.bought ? " dibeli" : ""}` : "✓ cukup"}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {d.bought && d.shortage > 0 ? (
                        <Link href="/admin/cash" className="px-3 py-1 rounded-lg border border-green-700 text-xs font-semibold text-green-700 hover:bg-green-50">
                          Beli → catat di Kas
                        </Link>
                      ) : canCreate && d.shortage > 0 && (
                        <ActionForm action={createProductionOrder} className="inline">
                          <input type="hidden" name="productId" value={d.productId} />
                          <input type="hidden" name="quantity" value={d.shortage} />
                          <input type="hidden" name="note" value={`Untuk ${d.orders} pesanan yang menunggu`} />
                          <SubmitButton className="px-3 py-1 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800 disabled:opacity-60">
                            Buat PO {d.shortage} pcs
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {canCreate && (
        <section id="buat-po" className="mb-8 scroll-mt-4">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Buat PO pengemasan</h2>
          <ProductionOrderForm
            products={products.map((p) => ({ id: p.id, name: p.nameId, stock: p.stock }))}
            recipes={Object.fromEntries(recipes)}
            materials={[...materials, ...packMats].map((m) => ({ id: m.id, name: m.name, unit: m.unit, kind: m.kind, stock: m.stock, reserved: reserved[m.id] ?? 0 }))}
            today={today}
          />
        </section>
      )}

      <section id="po-berjalan" className="mb-8 scroll-mt-4">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">PO berjalan ({open.length})</h2>
        {open.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Tidak ada PO yang perlu dikerjakan.</div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {open.map((po) => {
              const late = po.dueDate && toWibDate(po.dueDate) < today;
              const recipe = recipes.get(po.productId) ?? [];
              return (
                <div key={po.id} className="bg-white rounded-xl border border-gray-200 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-gray-400">{po.number}</p>
                      <p className="text-lg font-bold text-gray-900">
                        {po.quantity} pcs · {po.productName}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS[po.status].className}`}>
                      {STATUS[po.status].label}
                    </span>
                  </div>
                  <p className={`mt-1 text-sm ${late ? "text-red-600 font-semibold" : "text-gray-600"}`}>
                    {po.dueDate ? `Target: ${formatWibDate(toWibDate(po.dueDate))}${late ? " (lewat)" : ""}` : "Tanpa target tanggal"}
                  </p>
                  {po.note && <p className="mt-1 text-sm text-gray-700">📝 {po.note}</p>}
                  <p className="mt-1 text-xs text-gray-400">
                    Dibuat {formatWibDate(toWibDate(po.createdAt))}
                    {po.createdBy && ` oleh ${po.createdBy}`}
                  </p>

                  {recipe.length > 0 && (
                    <ul className="mt-3 rounded-lg bg-gray-50 p-3 text-xs space-y-0.5">
                      {recipe.map((r) => {
                        const m = matById.get(r.materialId);
                        if (!m) return null;
                        const need = r.quantity * po.quantity;
                        return (
                          <li key={r.materialId} className={need > m.stock ? "text-red-600" : "text-gray-600"}>
                            {m.name}: butuh {showQty(need, m.unit, m.kind)}, stok {showQty(m.stock, m.unit, m.kind)}
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {canWork && (
                    <div className="mt-4 space-y-3">
                      {po.status === "baru" && (
                        <form action={startProductionOrder.bind(null, po.id)}>
                          <button type="submit" className={`${btn} bg-amber-500 text-white hover:bg-amber-600`}>
                            ▶ Mulai kerjakan
                          </button>
                        </form>
                      )}
                      <ActionForm action={completeProductionOrder.bind(null, po.id)} className="flex flex-wrap items-end gap-2">
                        <label>
                          <span className="block text-xs text-gray-500 mb-1">Jadi (pcs)</span>
                          <input name="producedQty" type="number" min={1} required defaultValue={po.quantity} className={`w-24 ${input}`} />
                        </label>
                        <label className="flex-1 min-w-32">
                          <span className="block text-xs text-gray-500 mb-1">Catatan</span>
                          <input name="doneNote" maxLength={300} placeholder="opsional" className={`w-full ${input}`} />
                        </label>
                        <SubmitButton className={`${btn} bg-green-700 text-white hover:bg-green-800 py-2`}>✓ Selesai</SubmitButton>
                      </ActionForm>
                    </div>
                  )}
                  {canCreate && (
                    <div className="mt-3 text-right">
                      <DeleteButton
                        action={cancelProductionOrder.bind(null, po.id)}
                        confirmMessage={`Batalkan ${po.number}?`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Batalkan PO
                      </DeleteButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section id="goreng" className="mb-8 scroll-mt-4">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">Catat Goreng</h2>
        <p className="text-sm text-gray-500 mb-3">
          Catat bahan baku yang dipakai dan berat hasilnya. Stok bahan baku berkurang, stok hasil produksi bertambah.
        </p>
        {canWork &&
          (rawMaterials.length === 0 || outputs.length === 0 ? (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Tambahkan dulu{rawMaterials.length === 0 && " bahan baku"}
              {rawMaterials.length === 0 && outputs.length === 0 && " dan"}
              {outputs.length === 0 && " hasil produksi (mis. Bawang goreng curah)"} di menu{" "}
              <Link href={`/admin/stock?tab=${rawMaterials.length === 0 ? "bahan_baku" : "hasil_produksi"}`} className="underline">
                Stok
              </Link>
              .
            </div>
          ) : (
            <div className="mb-4">
              <FryingForm
                rawMaterials={rawMaterials.map((m) => ({ id: m.id, name: m.name, unit: m.unit, stock: m.stock }))}
                outputs={outputs.map((m) => ({ id: m.id, name: m.name, unit: m.unit, stock: m.stock }))}
                today={today}
              />
            </div>
          ))}

        {batches.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600 text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Bahan dipakai</th>
                  <th className="px-4 py-3 font-medium">Hasil</th>
                  <th className="px-4 py-3 font-medium text-right">Rendemen</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {batches.map((b) => {
                  const unit = matById.get(b.outputs[0]?.materialId ?? "")?.unit;
                  const outTotal = b.outputs.reduce((t, o) => t + o.quantity, 0);
                  // Yield against inputs in the same unit (e.g. kg bawang merah → kg curah).
                  const sameUnit = b.inputs.filter((i) => matById.get(i.materialId)?.unit === unit);
                  const inputTotal = sameUnit.reduce((t, i) => t - i.quantity, 0);
                  return (
                    <tr key={b.refId}>
                      <td className="px-4 py-2 whitespace-nowrap text-gray-600">{formatWibDate(toWibDate(b.date))}</td>
                      <td className="px-4 py-2 text-gray-700">
                        {b.inputs
                          .map((i) => {
                            const m = matById.get(i.materialId);
                            return `${formatQty(-i.quantity)} ${m?.unit ?? ""} ${m?.name ?? ""}`;
                          })
                          .join(", ")}
                        {(b.note || b.createdBy) && (
                          <span className="block text-xs text-gray-400">{[b.note, b.createdBy && `oleh ${b.createdBy}`].filter(Boolean).join(" · ")}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {b.outputs.map((o) => {
                          const m = matById.get(o.materialId);
                          return (
                            <span key={o.materialId} className="block">
                              <span className="font-semibold text-green-700">
                                {m ? showQty(o.quantity, m.unit, m.kind) : formatQty(o.quantity)} {m?.name}
                              </span>
                              {b.outputs.length > 1 && outTotal > 0 && (
                                <span className="text-xs text-gray-400"> · {Math.round((o.quantity / outTotal) * 100)}%</span>
                              )}
                            </span>
                          );
                        })}
                      </td>
                      <td className="px-4 py-2 text-right text-gray-600">
                        {inputTotal > 0 ? `${Math.round((outTotal / inputTotal) * 100)}%` : "—"}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {canCreate && b.refId && (
                          <DeleteButton
                            action={deleteFryingBatch.bind(null, b.refId)}
                            confirmMessage="Hapus catatan produksi goreng ini? Stok bahan baku dan hasil produksi dikembalikan."
                            className="text-xs text-red-600 hover:underline"
                          >
                            Hapus
                          </DeleteButton>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="riwayat-po" className="scroll-mt-4">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat PO</h2>
        {closed.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada.</div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600 text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">No. PO</th>
                  <th className="px-4 py-3 font-medium">Produk</th>
                  <th className="px-4 py-3 font-medium text-right">Dipesan</th>
                  <th className="px-4 py-3 font-medium text-right">Jadi</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Selesai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {closed.map((po) => (
                  <tr key={po.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-600">{po.number}</td>
                    <td className="px-4 py-2 text-gray-900">
                      {po.productName}
                      {po.doneNote && <span className="block text-xs text-gray-400">{po.doneNote}</span>}
                    </td>
                    <td className="px-4 py-2 text-right">{po.quantity}</td>
                    <td className="px-4 py-2 text-right font-semibold">{po.producedQty ?? "—"}</td>
                    <td className="px-4 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS[po.status].className}`}>
                        {STATUS[po.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-gray-600 whitespace-nowrap">
                      {po.doneAt ? `${formatWibDate(toWibDate(po.doneAt))}${po.doneBy ? ` · ${po.doneBy}` : ""}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Undo a PO marked Selesai by mistake: kept apart from the history so a status is never
            next to a cancel button. Only the last 7 days, and only while the goods are still in stock. */}
        {canCreate && undoable.length > 0 && (
          <details className="mt-3 rounded-lg border border-gray-200 bg-white p-3 text-sm">
            <summary className="cursor-pointer text-gray-500">Salah menandai PO selesai? (7 hari terakhir)</summary>
            <p className="mt-2 text-xs text-gray-500">
              Membatalkan mengurangi stok produk sebanyak hasil PO dan mengembalikan bahan / kemasan. PO yang barangnya sudah
              terjual tidak bisa dibatalkan; koreksi lewat Stock opname.
            </p>
            <ul className="mt-2 divide-y divide-gray-100">
              {undoable.map((po) => (
                <li key={po.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="text-gray-500">{po.number}</span> · {po.productName} · {po.producedQty} pcs
                  </span>
                  <DeleteButton
                    action={cancelProductionOrder.bind(null, po.id)}
                    confirmMessage={`Batalkan ${po.number} yang sudah selesai? Stok ${po.productName} dikurangi ${po.producedQty} pcs dan bahan/kemasan dikembalikan.`}
                    className="whitespace-nowrap rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Batalkan PO ini
                  </DeleteButton>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </div>
  );
}
