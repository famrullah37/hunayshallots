import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";
import FinanceTabs from "@/components/admin/FinanceTabs";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";
import { deleteVendorPayment, getPayables, getVendorPayments, payVendor } from "@/actions/payables";
import { deleteCashEntry } from "@/actions/cash";
import { getAccounts } from "@/actions/accounts";
import { pendingByVendor } from "@/actions/payment-requests";
import { prisma } from "@/lib/prisma";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hutang · Keuangan | Hunay Admin" };

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";

/** What is still owed to vendors for tempo purchases, per vendor, earliest due first; pay or undo. */
export default async function PayablesPage() {
  const user = await requirePermission("viewFinance");
  const canPay = can(user.role, "manageFinance");
  const isAdmin = user.role === "admin";
  const [{ open, total }, payments, accounts, pending, banked] = await Promise.all([
    getPayables(),
    getVendorPayments(),
    getAccounts(),
    pendingByVendor(),
    prisma.vendor.findMany({ where: { bankName: { not: null }, bankAccount: { not: null } }, select: { id: true } }),
  ]);
  // Vendors without bank details (Syarat bayar "Tunai") are paid in cash only: no transfer request.
  const hasBank = new Set(banked.map((v) => v.id));
  // Only cash is paid here directly; every bank transfer goes to the director as a request.
  const active = accounts.filter((a) => a.isActive && a.type === "tunai");
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const today = toWibDate(new Date());
  const dueLabel = (d: Date) => {
    const day = toWibDate(d);
    const days = Math.round((new Date(`${day}T00:00:00+07:00`).getTime() - new Date(`${today}T00:00:00+07:00`).getTime()) / 86_400_000);
    if (days < 0) return { text: `lewat ${-days} hari`, className: "bg-red-100 text-red-700" };
    if (days === 0) return { text: "hari ini", className: "bg-red-100 text-red-700" };
    if (days <= 3) return { text: `${days} hari lagi`, className: "bg-amber-100 text-amber-800" };
    return { text: `${days} hari lagi`, className: "bg-gray-100 text-gray-600" };
  };
  const overdue = open.reduce((t, g) => t + g.lines.filter((l) => toWibDate(l.dueDate) < today).reduce((s, l) => s + l.remaining, 0), 0);

  return (
    <div>
      <FinanceTabs active="payable" query="" />
      <p className="text-sm text-gray-500 mb-4">
        Pembelian <strong>tempo</strong> (dicatat di Kas → Pengeluaran dengan pilihan &quot;Tempo&quot;): stok sudah bertambah, tapi
        uangnya belum keluar. Kas baru berkurang saat hutang dibayar di sini.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        <div className="rounded-xl border border-green-700 bg-green-50 p-4">
          <p className="text-xs text-gray-500">Total hutang</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{formatIDR(total)}</p>
          <p className="text-xs text-gray-500">{open.length} vendor</p>
        </div>
        <div className={`rounded-xl border p-4 ${overdue ? "border-red-200 bg-red-50" : "border-gray-200 bg-white"}`}>
          <p className="text-xs text-gray-500">Lewat jatuh tempo</p>
          <p className={`text-2xl font-bold mt-1 ${overdue ? "text-red-700" : "text-gray-900"}`}>{formatIDR(overdue)}</p>
        </div>
      </div>

      {open.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-6">
          Tidak ada hutang ke vendor. Pembelian tempo dicatat di{" "}
          <Link href="/admin/cash" className="text-green-700 underline">
            Kas → Pengeluaran
          </Link>
          .
        </div>
      ) : (
        <div className="space-y-4 mb-8">
          {open.map((g) => (
            <section key={g.key} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-gray-50">
                <div>
                  <h2 className="font-semibold text-gray-900">{g.vendor}</h2>
                  {g.nextDue && (
                    <p className="text-xs text-gray-500">
                      Jatuh tempo terdekat {formatWibDate(toWibDate(g.nextDue))}{" "}
                      <span className={`ml-1 px-1.5 py-0.5 rounded-full font-semibold ${dueLabel(g.nextDue).className}`}>{dueLabel(g.nextDue).text}</span>
                    </p>
                  )}
                </div>
                <p className="text-lg font-bold text-gray-900">{formatIDR(g.remaining)}</p>
              </div>
              <table className="w-full text-sm">
                <thead className="text-gray-500 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">Tanggal beli</th>
                    <th className="px-4 py-2 font-medium">Pembelian</th>
                    <th className="px-4 py-2 font-medium text-right">Nilai</th>
                    <th className="px-4 py-2 font-medium text-right">Sisa</th>
                    <th className="px-4 py-2 font-medium">Jatuh tempo</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {g.lines.map((l) => {
                    const due = dueLabel(l.dueDate);
                    return (
                      <tr key={l.id}>
                        <td className="px-4 py-2 whitespace-nowrap text-gray-600">{formatWibDate(toWibDate(l.date))}</td>
                        <td className="px-4 py-2">{l.text}</td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">{formatIDR(l.amount)}</td>
                        <td className="px-4 py-2 text-right whitespace-nowrap font-semibold">
                          {formatIDR(l.remaining)}
                          {l.paid > 0 && <span className="block text-xs font-normal text-gray-400">dibayar {formatIDR(l.paid)}</span>}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          {formatWibDate(toWibDate(l.dueDate))}
                          <span className={`ml-1 text-xs px-1.5 py-0.5 rounded-full font-semibold ${due.className}`}>{due.text}</span>
                        </td>
                        <td className="px-4 py-2 text-right">
                          {isAdmin && l.paid === 0 && (
                            <DeleteButton
                              action={deleteCashEntry.bind(null, l.id)}
                              confirmMessage="Hapus pembelian tempo ini? Stoknya ikut dikurangi lagi."
                              className="text-xs text-gray-400 hover:text-red-600 hover:underline"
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
              {canPay && (
              <div className="border-t border-gray-100 px-4 py-3">
                {pending.get(g.key) && (
                  <p className="mb-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
                    ⏳ Sudah diajukan ke Direktur:{" "}
                    <Link href="/admin/pengajuan" className="font-semibold underline">
                      {pending.get(g.key)!.numbers.join(", ")}
                    </Link>{" "}
                    · {formatIDR(pending.get(g.key)!.amount)}. Hutang lunas otomatis setelah Direktur menandai sudah ditransfer.
                  </p>
                )}
                {!hasBank.has(g.key) && (
                  <p className="mb-3 text-xs text-gray-500">
                    💵 Vendor tanpa rekening: bayar tunai di bawah, atau lengkapi rekeningnya di{" "}
                    <Link href="/admin/cash/vendor" className="text-green-700 underline">
                      Data vendor
                    </Link>{" "}
                    untuk transfer.
                  </p>
                )}
                {hasBank.has(g.key) && g.remaining - (pending.get(g.key)?.amount ?? 0) > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/pengajuan?jenis=transfer&vendor=${encodeURIComponent(g.key)}&nominal=${g.remaining - (pending.get(g.key)?.amount ?? 0)}`}
                    className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800"
                  >
                    🏦 Ajukan transfer ke Direktur
                  </Link>
                  <span className="text-xs text-gray-500">Rekening vendor terisi otomatis dari Data Vendor. Atau bayar tunai di bawah.</span>
                </div>
                )}
                {active.length === 0 ? (
                  <p className="text-sm text-gray-500">Belum ada akun kas tunai untuk bayar tunai.</p>
                ) : (
                  <ActionForm action={payVendor.bind(null, g.key)} className="grid gap-2 sm:grid-cols-5 items-end">
                    <label className="text-sm">
                      <span className="block text-gray-600 mb-1">Bayar (Rp)</span>
                      <input name="amount" inputMode="numeric" defaultValue={g.remaining} required className={input} />
                    </label>
                    <label className="text-sm">
                      <span className="block text-gray-600 mb-1">Tunai dari</span>
                      <select name="accountId" className={input} defaultValue={active[0].id}>
                        {active.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm">
                      <span className="block text-gray-600 mb-1">Tanggal</span>
                      <input name="date" type="date" defaultValue={today} max={today} required className={input} />
                    </label>
                    <label className="text-sm">
                      <span className="block text-gray-600 mb-1">Catatan</span>
                      <input name="note" maxLength={200} placeholder="opsional, mis. dibayar ke sopir" className={input} />
                    </label>
                    <SubmitButton className="rounded-lg border border-green-700 bg-white px-4 py-2 text-sm font-semibold text-green-800 hover:bg-green-50 transition disabled:opacity-60">
                      Bayar tunai
                    </SubmitButton>
                  </ActionForm>
                )}
                <p className="mt-1 text-xs text-gray-500">Bisa dicicil. Pembayaran dipakai untuk pembelian yang jatuh temponya paling dekat dulu.</p>
              </div>
              )}
            </section>
          ))}
        </div>
      )}

      {payments.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Pembayaran terakhir</h2>
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-left">
                <tr>
                  <th className="px-4 py-2 font-medium">Tanggal</th>
                  <th className="px-4 py-2 font-medium">Vendor</th>
                  <th className="px-4 py-2 font-medium">Untuk</th>
                  <th className="px-4 py-2 font-medium">Akun</th>
                  <th className="px-4 py-2 font-medium text-right">Jumlah</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-gray-600">{formatWibDate(toWibDate(p.date))}</td>
                    <td className="px-4 py-2">{p.vendor ?? "-"}</td>
                    <td className="px-4 py-2 text-gray-600">
                      {p.note ?? "-"}
                      {p.createdBy && <span className="block text-xs text-gray-400">oleh {p.createdBy}</span>}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">{(p.accountId && accountName.get(p.accountId)) ?? "-"}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{formatIDR(p.amount)}</td>
                    <td className="px-4 py-2 text-right">
                      {canPay && (
                      <DeleteButton
                        action={deleteVendorPayment.bind(null, p.id)}
                        confirmMessage={`Batalkan pembayaran ${formatIDR(p.amount)} ke ${p.vendor ?? "vendor"}? Hutangnya terbuka lagi dan uangnya kembali ke akun.`}
                        className="text-xs text-gray-400 hover:text-red-600 hover:underline"
                      >
                        Batalkan
                      </DeleteButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
