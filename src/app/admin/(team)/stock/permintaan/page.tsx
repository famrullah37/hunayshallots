import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { cancelStockRequest, createStockRequest, declineStockRequest, getStockRequests } from "@/actions/stock-requests";
import { createProductionOrder } from "@/actions/production";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Permintaan Stok | Hunay Admin" };

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";
const STATUS: Record<string, { label: string; className: string }> = {
  diajukan: { label: "Menunggu Produksi", className: "bg-amber-100 text-amber-800" },
  jadi_po: { label: "Jadi PO", className: "bg-green-100 text-green-700" },
  ditolak: { label: "Ditolak", className: "bg-red-100 text-red-700" },
  dibatalkan: { label: "Dibatalkan", className: "bg-gray-100 text-gray-500" },
};
const PO_STATUS: Record<string, string> = { baru: "PO baru", dikerjakan: "sedang dikemas", selesai: "selesai diproduksi", batal: "PO dibatalkan" };
const when = (d: Date) => `${formatWibDate(toWibDate(d))} ${d.toLocaleTimeString("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" })}`;

/**
 * Stock requests: anyone on the team asks for a packed product (e.g. the shop runs low); the admin
 * turns it into a PO or declines it. The requester's name stays on the PO and in the activity log.
 */
export default async function StockRequestsPage() {
  const user = await requirePermission("viewStockRequests");
  const canHandle = can(user.role, "handleStockRequests");
  const canRequest = can(user.role, "requestStock");
  const [requests, products] = await Promise.all([
    getStockRequests(),
    prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }], NOT: { category: "dagangan" } },
      select: { id: true, nameId: true, stock: true },
      orderBy: [{ sortOrder: "asc" }, { nameId: "asc" }],
    }),
  ]);
  const open = requests.filter((r) => r.status === "diajukan");
  const history = requests.filter((r) => r.status !== "diajukan");
  const stockOf = new Map(products.map((p) => [p.id, p.stock]));

  return (
    <div className="max-w-5xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Permintaan stok</h1>
      <p className="text-sm text-gray-500 mb-5">
        Butuh produk jadi (mis. stok toko menipis)? Ajukan di sini. Produksi menjadikannya PO dan mengemasnya, atau menolak dengan
        alasan. Nama yang meminta tercatat di PO dan Log Aktivitas.
      </p>

      {canRequest && (
      <section className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-3">Ajukan permintaan</h2>
        <ActionForm action={createStockRequest} className="grid gap-3 sm:grid-cols-4 items-end">
          <label className="text-sm sm:col-span-2">
            <span className="block text-gray-600 mb-1">Produk</span>
            <select name="productId" required defaultValue="" className={input}>
              <option value="" disabled>
                — pilih produk —
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nameId} (stok {p.stock})
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Jumlah (pcs)</span>
            <input name="quantity" type="number" min={1} required className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Keterangan</span>
            <input name="note" maxLength={300} placeholder="mis. untuk toko, pesanan reseller" className={input} />
          </label>
          <div className="sm:col-span-4 flex flex-wrap items-center gap-4">
            <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-60">Kirim ke Produksi</SubmitButton>
            <label className="flex items-center gap-2 text-xs text-gray-600">
              <input type="checkbox" name="dup" value="1" className="accent-green-600" />
              Tetap ajukan walaupun sudah ada PO / permintaan untuk produk ini
            </label>
          </div>
          <p className="sm:col-span-4 text-xs text-gray-400">
            Pesanan yang kurang stok tidak perlu diminta di sini: kekurangannya sudah terlihat Admin di Produksi → Kebutuhan dari pesanan.
          </p>
        </ActionForm>
      </section>
      )}

      <section className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Menunggu Produksi ({open.length})</h2>
        {open.length === 0 ? (
          <p className="text-sm text-gray-500">Tidak ada.</p>
        ) : (
          <div className="space-y-3">
            {open.map((r) => (
              <div key={r.id} className="bg-white rounded-xl border border-amber-200 p-4 space-y-3">
                <div className="text-sm">
                  <p className="font-semibold text-gray-900">
                    {r.quantity} pcs {r.productName}
                    <span className="ml-2 text-xs font-normal text-gray-500">{r.number}</span>
                  </p>
                  <p className="text-gray-600">
                    Diminta <strong>{r.requestedBy ?? "-"}</strong>
                    {r.requestedRole && ` (${r.requestedRole})`} · {when(r.createdAt)} · stok sekarang {stockOf.get(r.productId) ?? "-"} pcs
                  </p>
                  {r.note && <p className="text-gray-700">{r.note}</p>}
                </div>
                {canHandle ? (
                  <div className="space-y-2 border-t border-gray-100 pt-3">
                    <ActionForm action={createProductionOrder} className="grid gap-2 sm:grid-cols-4 items-end">
                      <input type="hidden" name="requestId" value={r.id} />
                      <input type="hidden" name="productId" value={r.productId} />
                      <label className="text-sm">
                        <span className="block text-gray-600 mb-1">Jumlah PO (pcs)</span>
                        <input name="quantity" type="number" min={1} defaultValue={r.quantity} required className={input} />
                      </label>
                      <label className="text-sm">
                        <span className="block text-gray-600 mb-1">Target selesai</span>
                        <input name="dueDate" type="date" className={input} />
                      </label>
                      <label className="flex items-center gap-2 text-xs text-gray-600">
                        <input type="checkbox" name="force" value="1" /> Tetap kirim walau curah / kemasan kurang
                      </label>
                      <label className="flex items-center gap-2 text-xs text-gray-600">
                        <input type="checkbox" name="dup" value="1" /> Tetap buat walau sudah ada PO lain
                      </label>
                      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-60">
                        Jadikan PO
                      </SubmitButton>
                    </ActionForm>
                    <ActionForm action={declineStockRequest.bind(null, r.id)} className="flex flex-wrap items-end gap-2">
                      <input name="reason" maxLength={300} placeholder="alasan ditolak" className={`${input} w-72`} />
                      <SubmitButton className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                        Tolak
                      </SubmitButton>
                    </ActionForm>
                  </div>
                ) : (
                  r.requestedById === user.id && (
                    <DeleteButton
                      action={cancelStockRequest.bind(null, r.id)}
                      confirmMessage={`Batalkan permintaan ${r.number}?`}
                      className="text-xs text-gray-400 hover:text-red-600 hover:underline"
                    >
                      Batalkan permintaan
                    </DeleteButton>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat</h2>
        {history.length === 0 ? (
          <p className="text-sm text-gray-500">Belum ada.</p>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-left">
                <tr>
                  <th className="px-4 py-2 font-medium">No.</th>
                  <th className="px-4 py-2 font-medium">Permintaan</th>
                  <th className="px-4 py-2 font-medium">Diminta oleh</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {history.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-500">{r.number}</td>
                    <td className="px-4 py-2">
                      {r.quantity} pcs {r.productName}
                      {r.note && <span className="block text-xs text-gray-400">{r.note}</span>}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {r.requestedBy ?? "-"}
                      <span className="block text-xs text-gray-400">
                        {r.requestedRole ?? ""} · {when(r.createdAt)}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS[r.status]?.className ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span>
                      {r.po && (
                        <span className="block text-xs text-gray-600">
                          {r.po.number} · {PO_STATUS[r.po.status] ?? r.po.status}
                        </span>
                      )}
                      {r.decisionNote && <span className="block text-xs text-gray-500">&quot;{r.decisionNote}&quot;</span>}
                      {r.decidedBy && <span className="block text-xs text-gray-400">oleh {r.decidedBy}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canHandle && (
        <p className="mt-4 text-xs text-gray-500">
          PO yang dibuat di sini juga tampil di{" "}
          <Link href="/admin/production#po-berjalan" className="text-green-700 underline">
            Produksi
          </Link>{" "}
          dengan catatan &quot;Dari permintaan … dari …&quot;.
        </p>
      )}
    </div>
  );
}
