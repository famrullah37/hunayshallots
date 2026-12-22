import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { getPayouts, recordPayouts, undoPayout } from "@/actions/payouts";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { formatIDR } from "@/lib/currency";
import { formatWibDate } from "@/lib/period";
import { getAccountDefaults } from "@/lib/accounts-server";
import { PAYOUT_CHANNELS, PAYOUT_MAX_DAYS, PAYOUT_MIN_DAYS } from "@/lib/payout";
import type { PayoutState } from "@/lib/payout";
import FinanceTabs from "@/components/admin/FinanceTabs";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pencairan Marketplace | Hunay Admin" };

const CHANNEL_LABEL: Record<string, string> = { tiktok: "TikTok Shop", shopee: "Shopee" };
const STATE: Record<PayoutState, { label: string; className: string }> = {
  menunggu: { label: "Belum waktunya", className: "bg-gray-100 text-gray-600" },
  cek: { label: "Cek saldo penjual", className: "bg-amber-100 text-amber-800" },
  lewat: { label: `Lewat ${PAYOUT_MAX_DAYS} hari`, className: "bg-red-100 text-red-700" },
};
const input = "border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export default async function PayoutPage() {
  const user = await requirePermission("viewFinance");
  const canRecord = can(user.role, "markPaid");
  const isAdmin = user.role === "admin";
  const [{ pending, done, today }, accounts, defaults, lastUsed] = await Promise.all([
    getPayouts(),
    prisma.account.findMany({ where: { isActive: true, type: { not: "tunai" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getAccountDefaults(),
    // The account each platform paid into last time is the usual choice.
    Promise.all(
      PAYOUT_CHANNELS.map((c) =>
        prisma.orderPayment.findFirst({ where: { channel: c, accountId: { not: null } }, orderBy: { paidAt: "desc" }, select: { accountId: true } }),
      ),
    ),
  ]);
  const sum = (state?: PayoutState) => pending.filter((p) => !state || p.state === state).reduce((s, p) => s + p.expected, 0);

  return (
    <div>
      <FinanceTabs active="payout" query="" />
      <p className="text-sm text-gray-500 mb-4">
        Pesanan TikTok Shop dan Shopee yang sudah <strong>Selesai</strong> (diterima pembeli). Dananya cair ke saldo penjual{" "}
        {PAYOUT_MIN_DAYS}–{PAYOUT_MAX_DAYS} hari kemudian, jadi pesanan ini belum Lunas. Cek di aplikasi penjual, lalu centang yang
        sudah cair dan isi jumlah yang benar-benar masuk. Penarikan dari saldo penjual ke bank dicatat di Kas → Pindah dana.
      </p>

      <div className="grid gap-3 sm:grid-cols-3 mb-6">
        {[
          { label: "Menunggu cair", value: sum(), note: `${pending.length} pesanan` },
          { label: "Sudah waktunya dicek", value: sum("cek"), note: `${PAYOUT_MIN_DAYS}–${PAYOUT_MAX_DAYS} hari sejak diterima` },
          { label: `Lewat ${PAYOUT_MAX_DAYS} hari`, value: sum("lewat"), note: "cek di Seller Center / ajukan komplain" },
        ].map((c) => (
          <div key={c.label} className="bg-white rounded-xl border border-gray-200 p-4">
            <p className="text-xs text-gray-500">{c.label}</p>
            <p className="text-xl font-bold text-gray-900">{formatIDR(c.value)}</p>
            <p className="text-xs text-gray-400">{c.note}</p>
          </div>
        ))}
      </div>

      {accounts.length === 0 && canRecord && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Belum ada akun untuk dana cair. Minta admin membuat akun <strong>Saldo TikTok Shop</strong> dan <strong>Saldo Shopee</strong>{" "}
          (jenis e-wallet) di{" "}
          <Link href="/admin/cash/akun" className="underline">
            Akun Kas, Bank &amp; QRIS
          </Link>
          .
        </div>
      )}

      {PAYOUT_CHANNELS.map((channel, i) => {
        const rows = pending.filter((p) => p.channel === channel);
        const preset = lastUsed[i]?.accountId ?? defaults.marketplace ?? "";
        return (
          <section key={channel} className="mb-8">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">
              {CHANNEL_LABEL[channel]} ({rows.length})
            </h2>
            {rows.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Tidak ada dana yang menunggu cair.</div>
            ) : (
              <ActionForm action={recordPayouts} className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-gray-500 text-left">
                    <tr>
                      {canRecord && <th className="px-3 py-2 font-medium">Cair</th>}
                      <th className="px-3 py-2 font-medium">Pesanan</th>
                      <th className="px-3 py-2 font-medium">Diterima pembeli</th>
                      <th className="px-3 py-2 font-medium">Perkiraan cair</th>
                      <th className="px-3 py-2 font-medium text-right">Perkiraan</th>
                      {canRecord && <th className="px-3 py-2 font-medium text-right">Jumlah cair</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {rows.map((p) => (
                      <tr key={p.id}>
                        {canRecord && (
                          <td className="px-3 py-2">
                            <input type="checkbox" name="orderId" value={p.id} aria-label={`Sudah cair ${p.externalId}`} className="w-4 h-4 accent-green-600" />
                          </td>
                        )}
                        <td className="px-3 py-2">
                          <p className="font-medium text-gray-900">{p.externalId}</p>
                          <p className="text-xs text-gray-400">{p.customerName ?? "-"}</p>
                        </td>
                        <td className="px-3 py-2 text-gray-600">
                          {formatWibDate(p.receivedOn)}
                          <span className="block text-xs text-gray-400">{p.days} hari lalu</span>
                        </td>
                        <td className="px-3 py-2">
                          <span className="text-gray-600">
                            {formatWibDate(p.from)} – {formatWibDate(p.to)}
                          </span>
                          <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${STATE[p.state].className}`}>{STATE[p.state].label}</span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatIDR(p.expected)}
                          {p.fee > 0 && <span className="block text-xs text-gray-400">total {formatIDR(p.total)} − potongan {formatIDR(p.fee)}</span>}
                        </td>
                        {canRecord && (
                          <td className="px-3 py-2 text-right">
                            <input
                              name={`amount_${p.id}`}
                              type="number"
                              min={0}
                              max={p.total}
                              step={1}
                              defaultValue={p.expected}
                              aria-label={`Jumlah cair ${p.externalId}`}
                              className={`w-32 text-right ${input}`}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {canRecord && (
                  <div className="flex flex-wrap items-end gap-3 border-t border-gray-100 p-3">
                    <label>
                      <span className="block text-xs text-gray-500 mb-1">Tanggal cair</span>
                      <input name="date" type="date" required max={today} defaultValue={today} className={input} />
                    </label>
                    <label>
                      <span className="block text-xs text-gray-500 mb-1">Masuk ke akun</span>
                      <select name="accountId" required defaultValue={accounts.some((a) => a.id === preset) ? preset : ""} className={input}>
                        <option value="">— pilih akun —</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <SubmitButton className="px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
                      Catat yang dicentang sudah cair
                    </SubmitButton>
                    <p className="basis-full text-xs text-gray-400">
                      Jumlah cair berbeda dari perkiraan (potongan tambahan, ongkir, voucher penjual)? Isi angka yang benar-benar masuk:
                      selisihnya otomatis menjadi potongan marketplace pesanan itu.
                    </p>
                  </div>
                )}
              </ActionForm>
            )}
          </section>
        );
      })}

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Sudah cair (30 hari terakhir)</h2>
      {done.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Belum ada pencairan yang dicatat.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Tanggal cair</th>
                <th className="px-3 py-2 font-medium">Pesanan</th>
                <th className="px-3 py-2 font-medium">Akun</th>
                <th className="px-3 py-2 font-medium text-right">Cair</th>
                {isAdmin && <th className="px-3 py-2"></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {done.map((d) => (
                <tr key={`${d.channel}:${d.orderRef}`}>
                  <td className="px-3 py-2 text-gray-600">{formatWibDate(d.paidOn)}</td>
                  <td className="px-3 py-2">
                    <p className="text-gray-900">
                      {CHANNEL_LABEL[d.channel]} · {d.externalId}
                    </p>
                    <p className="text-xs text-gray-400">
                      {d.customerName ?? "-"}
                      {d.by && ` · dicatat ${d.by}`}
                    </p>
                  </td>
                  <td className="px-3 py-2 text-gray-600">{d.account}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatIDR(d.amount)}
                    {d.adjust !== 0 && (
                      <span className="block text-xs text-amber-700">
                        {d.adjust > 0 ? "kurang" : "lebih"} {formatIDR(Math.abs(d.adjust))} dari perkiraan
                      </span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-3 py-2 text-right">
                      <DeleteButton
                        action={undoPayout.bind(null, d.channel, d.orderRef)}
                        confirmMessage={`Batalkan pencairan ${d.externalId}? Pesanan kembali menunggu cair dan potongannya dikembalikan.`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Batalkan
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
  );
}
