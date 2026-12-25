import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";
import { deleteClosing, getClosing, getPosDaySummary, getRecentClosings } from "@/actions/closing";
import CloseCashForm from "@/components/admin/CloseCashForm";
import DeleteButton from "@/components/admin/DeleteButton";
import { formatWibDate, isDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tutup Kasir | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

export default async function CloseCashPage({ searchParams }: { searchParams: Promise<{ tanggal?: string }> }) {
  const user = await requirePermission("viewClosing");
  const isAdmin = user.role === "admin";
  // Admin, finance and director check the till: any date, per cashier, every receipt.
  const reviewer = user.role !== "kasir";
  const canClose = can(user.role, "closeCash");
  const today = toWibDate(new Date());
  const { tanggal } = await searchParams;
  // Staff close today only; the admin can look back and close a missed day.
  const date = reviewer && isDate(tanggal) && tanggal <= today ? tanggal : today;

  const [summary, closing, history] = await Promise.all([getPosDaySummary(date), getClosing(date), getRecentClosings()]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {!reviewer && <Link href="/admin/pos" className="text-sm text-gray-500 hover:text-green-700">← POS</Link>}
          <h1 className="text-2xl font-bold text-gray-900">Tutup Kasir · {formatWibDate(date)}</h1>
        </div>
        {reviewer && (
          <form className="flex items-center gap-2">
            <input type="date" name="tanggal" defaultValue={date} max={today} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
            <button className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm">Lihat</button>
          </form>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Transaksi" value={String(summary.transactions)} />
        <Stat label="Tunai" value={rupiah(summary.cash)} />
        <Stat label="Transfer" value={rupiah(summary.transfer)} />
        <Stat label="QRIS" value={rupiah(summary.qris)} />
        <Stat label="Total penjualan" value={rupiah(summary.total)} strong />
      </div>

      {summary.items.length > 0 && (
        <details className="bg-white rounded-xl border border-gray-200 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-gray-700">Produk terjual hari ini ({summary.items.length})</summary>
          <table className="w-full text-sm mt-2">
            <tbody className="divide-y divide-gray-100">
              {summary.items.map((i) => (
                <tr key={i.name}>
                  <td className="py-1.5">{i.name}</td>
                  <td className="py-1.5 text-right text-gray-500">× {i.quantity}</td>
                  <td className="py-1.5 text-right">{rupiah(i.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {reviewer && summary.cashiers.length > 0 && (
        <section className="bg-white rounded-xl border border-gray-200 p-4">
          <h2 className="text-sm font-semibold text-gray-700 mb-2">Per kasir</h2>
          <table className="w-full text-sm">
            <thead className="text-gray-500 text-left">
              <tr>
                <th className="py-1 font-medium">Kasir</th>
                <th className="py-1 font-medium text-right">Trx</th>
                <th className="py-1 font-medium text-right">Tunai</th>
                <th className="py-1 font-medium text-right">Voucher</th>
                <th className="py-1 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {summary.cashiers.map((c) => (
                <tr key={c.name}>
                  <td className="py-1.5">{c.name}</td>
                  <td className="py-1.5 text-right">{c.transactions}</td>
                  <td className="py-1.5 text-right">{rupiah(c.cash)}</td>
                  <td className="py-1.5 text-right text-amber-700">{c.discount ? `−${rupiah(c.discount)}` : "-"}</td>
                  <td className="py-1.5 text-right font-semibold">{rupiah(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {reviewer && summary.sales.length > 0 && (
        <details className="bg-white rounded-xl border border-gray-200 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-gray-700">Semua transaksi ({summary.sales.length})</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-sm mt-2">
              <thead className="text-gray-500 text-left">
                <tr>
                  <th className="py-1 pr-3 font-medium">Jam</th>
                  <th className="py-1 pr-3 font-medium">No. struk</th>
                  <th className="py-1 pr-3 font-medium">Kasir</th>
                  <th className="py-1 pr-3 font-medium">Barang</th>
                  <th className="py-1 pr-3 font-medium">Bayar</th>
                  <th className="py-1 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {summary.sales.map((s) => (
                  <tr key={s.id} className={`align-top ${s.cancelled ? "text-gray-400 line-through" : ""}`}>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{s.time.toLocaleTimeString("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" })}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap text-xs">{s.receiptNo}</td>
                    <td className="py-1.5 pr-3">{s.cashier}</td>
                    <td className="py-1.5 pr-3">
                      {s.items}
                      {s.customer && <span className="block text-xs text-gray-400">{s.customer}</span>}
                      {s.voucher && <span className="block text-xs text-amber-700">voucher {s.voucher.code} −{rupiah(s.voucher.discount)}</span>}
                    </td>
                    <td className="py-1.5 pr-3 capitalize">{s.method}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">{rupiah(s.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-gray-500">Transaksi dicoret = dibatalkan (tidak dihitung). Membatalkan penjualan: oleh Admin, menu Pesanan, filter POS.</p>
        </details>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        {closing ? (
          <div className="text-sm space-y-1">
            <p className="font-semibold text-gray-900 mb-2">
              ✓ Sudah ditutup oleh {closing.closedBy ?? "-"} ·{" "}
              {closing.createdAt.toLocaleTimeString("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" })}
            </p>
            <p>Seharusnya di laci: {rupiah(closing.expectedCash)} · Dihitung: {rupiah(closing.countedCash)}</p>
            <p className={closing.difference === 0 ? "text-green-700 font-semibold" : "text-red-600 font-semibold"}>
              {closing.difference === 0
                ? "Cocok ✓"
                : `Selisih ${closing.difference > 0 ? "lebih" : "kurang"} ${rupiah(Math.abs(closing.difference))} (tercatat di buku kas)`}
            </p>
            {summary.cash !== closing.cashSales && (
              <p className="text-amber-700">
                Penjualan tunai berubah sejak ditutup ({rupiah(closing.cashSales)} → {rupiah(summary.cash)}).
                {isAdmin ? " Hapus penutupan di bawah lalu tutup ulang." : " Hubungi admin."}
              </p>
            )}
          </div>
        ) : !canClose ? (
          <p className="text-sm text-gray-500">Belum ditutup. Kasir menutup kasir di akhir hari; admin bisa menutup hari yang terlewat.</p>
        ) : (
          <>
            <h2 className="font-semibold text-gray-900 mb-1">Hitung uang di laci</h2>
            <p className="text-sm text-gray-500 mb-4">
              Transfer dan QRIS masuk rekening, jadi yang dihitung hanya uang tunai. Selisih (lebih/kurang) otomatis dicatat di
              buku kas supaya saldo di Keuangan sama dengan uang sebenarnya.
            </p>
            <CloseCashForm date={date} cashSales={summary.cash} />
          </>
        )}
      </div>

      <div>
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Riwayat tutup kasir</h2>
        {history.length === 0 ? (
          <p className="text-gray-500 text-sm">Belum ada.</p>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-left">
                <tr>
                  <th className="px-4 py-2 font-medium">Tanggal</th>
                  <th className="px-4 py-2 font-medium text-right">Trx</th>
                  <th className="px-4 py-2 font-medium text-right">Tunai</th>
                  <th className="px-4 py-2 font-medium text-right">Transfer + QRIS</th>
                  <th className="px-4 py-2 font-medium text-right">Seharusnya</th>
                  <th className="px-4 py-2 font-medium text-right">Dihitung</th>
                  <th className="px-4 py-2 font-medium text-right">Selisih</th>
                  <th className="px-4 py-2 font-medium">Oleh</th>
                  {isAdmin && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {history.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {reviewer ? (
                        <Link href={`/admin/pos/tutup?tanggal=${toWibDate(c.date)}`} className="text-green-700 hover:underline">
                          {formatWibDate(toWibDate(c.date))}
                        </Link>
                      ) : (
                        formatWibDate(toWibDate(c.date))
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">{c.transactions}</td>
                    <td className="px-4 py-2 text-right">{rupiah(c.cashSales)}</td>
                    <td className="px-4 py-2 text-right">{rupiah(c.transferSales + c.qrisSales)}</td>
                    <td className="px-4 py-2 text-right">{rupiah(c.expectedCash)}</td>
                    <td className="px-4 py-2 text-right">{rupiah(c.countedCash)}</td>
                    <td className={`px-4 py-2 text-right font-semibold ${c.difference === 0 ? "text-green-700" : "text-red-600"}`}>
                      {c.difference === 0 ? "✓" : `${c.difference > 0 ? "+" : "−"}${rupiah(Math.abs(c.difference))}`}
                    </td>
                    <td className="px-4 py-2 text-gray-500">{c.closedBy ?? "-"}</td>
                    {isAdmin && (
                      <td className="px-4 py-2">
                        <DeleteButton
                          action={deleteClosing.bind(null, c.id)}
                          confirmMessage="Hapus penutupan ini? Catatan selisih kasnya juga dihapus, lalu hari ini bisa ditutup ulang."
                          className="text-xs text-red-600 hover:underline"
                        >
                          Hapus
                        </DeleteButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-lg font-bold mt-0.5 ${strong ? "text-green-700" : "text-gray-900"}`}>{value}</p>
    </div>
  );
}
