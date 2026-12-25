import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import FinanceTabs from "@/components/admin/FinanceTabs";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";
import {
  canApprovePayments,
  cancelPaymentRequest,
  completePaymentRequest,
  createPaymentRequest,
  decidePaymentRequest,
  getPaymentRequests,
  type PaymentRequestRow,
} from "@/actions/payment-requests";
import { getAccounts } from "@/actions/accounts";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/roles";
import { TRANSFER_CATEGORIES } from "@/lib/cash";
import { formatIDR } from "@/lib/currency";
import { owedToVendor } from "@/lib/payables-server";
import { transferWarnings, vendorOfDebt } from "@/lib/vendor-bank";
import { addDays, formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pengajuan · Keuangan | Hunay Admin" };

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm";
const STATUS: Record<string, { label: string; className: string }> = {
  diajukan: { label: "Menunggu persetujuan", className: "bg-amber-100 text-amber-800" },
  disetujui: { label: "Disetujui, belum ditransfer", className: "bg-blue-100 text-blue-700" },
  selesai: { label: "Selesai", className: "bg-green-100 text-green-700" },
  ditolak: { label: "Ditolak", className: "bg-red-100 text-red-700" },
  dibatalkan: { label: "Dibatalkan", className: "bg-gray-100 text-gray-500" },
};

/**
 * Payment requests: finance asks for daily cash or a bank transfer; the director approves and
 * pays every transfer, then marks it done with the bank used, which admin and finance see here.
 */
export default async function PaymentRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ jenis?: string; vendor?: string; nominal?: string }>;
}) {
  const user = await requirePermission("viewFinance");
  const canRequest = can(user.role, "requestPayments");
  const [approver, requests, accounts] = await Promise.all([canApprovePayments(), getPaymentRequests(), getAccounts()]);
  const params = await searchParams;
  const today = toWibDate(new Date());
  const active = accounts.filter((a) => a.isActive);
  const cashAccounts = active.filter((a) => a.type === "tunai");
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  // "Ajukan transfer" from the Hutang page: the vendor's bank details and what is owed.
  let vendorPrefill: { key: string; name: string; owed: number; bankName: string; bankAccount: string; bankHolder: string } | null = null;
  if (canRequest && params.vendor) {
    const owed = await owedToVendor(prisma, params.vendor);
    if (owed.owed > 0) {
      const v = await vendorOfDebt(owed);
      vendorPrefill = {
        key: params.vendor,
        name: v?.name ?? owed.vendor ?? "",
        owed: owed.owed,
        bankName: v?.bankName ?? "",
        bankAccount: v?.bankAccount ?? "",
        bankHolder: v?.bankHolder ?? "",
      };
    }
  }
  const transferFirst = params.jenis === "transfer" || Boolean(vendorPrefill);
  const nominal = Math.min(Number(params.nominal) || vendorPrefill?.owed || 0, vendorPrefill?.owed ?? Infinity) || "";

  const waiting = requests.filter((r) => r.status === "diajukan");
  const approved = requests.filter((r) => r.status === "disetujui");
  const history = requests.filter((r) => !["diajukan", "disetujui"].includes(r.status));
  const warnings = await transferWarnings([...waiting, ...approved]);

  const kasForm = (
    <section className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="font-semibold text-gray-900 mb-1">💵 Kas harian (tunai)</h2>
      <p className="text-xs text-gray-500 mb-3">Uang tunai dari Direktur untuk pembayaran tunai besok. Pembayaran tunai tidak perlu persetujuan lagi.</p>
      {cashAccounts.length === 0 ? (
        <p className="text-sm text-amber-700">Belum ada akun kas tunai. Admin menambahkan &quot;Kas Keuangan&quot; di Keuangan → Akun Kas, Bank &amp; QRIS.</p>
      ) : (
        <ActionForm action={createPaymentRequest} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="kind" value="kas" />
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Untuk tanggal</span>
            <input name="forDate" type="date" defaultValue={addDays(today, 1)} min={today} required className={input} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Nominal (Rp)</span>
            <input name="amount" inputMode="numeric" required placeholder="500000" className={input} />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="block text-gray-600 mb-1">Diterima di akun</span>
            <select name="toAccountId" className={input} defaultValue={cashAccounts[0].id}>
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="block text-gray-600 mb-1">Rincian kebutuhan</span>
            <textarea name="purpose" rows={3} required maxLength={1000} placeholder={"Gas 3 tabung 150.000\nUpah harian 2 orang 200.000\nOngkir 150.000"} className={input} />
          </label>
          <div className="sm:col-span-2">
            <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-60">Ajukan kas</SubmitButton>
          </div>
        </ActionForm>
      )}
    </section>
  );

  const transferForm = (
    <section className={`bg-white rounded-xl border p-5 ${vendorPrefill ? "border-green-600" : "border-gray-200"}`}>
      <h2 className="font-semibold text-gray-900 mb-1">🏦 Transfer bank</h2>
      <p className="text-xs text-gray-500 mb-3">
        Semua transfer wajib disetujui Direktur. Untuk membayar hutang vendor, klik &quot;Ajukan transfer&quot; di halaman Hutang supaya
        rekeningnya terisi otomatis.
      </p>
      <ActionForm action={createPaymentRequest} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="kind" value="transfer" />
        {vendorPrefill ? (
          <p className="sm:col-span-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            Bayar hutang <strong>{vendorPrefill.name}</strong> · sisa {formatIDR(vendorPrefill.owed)}
            <input type="hidden" name="vendorKey" value={vendorPrefill.key} />
          </p>
        ) : (
          <label className="text-sm sm:col-span-2">
            <span className="block text-gray-600 mb-1">Kategori pengeluaran</span>
            <select name="category" className={input} defaultValue="">
              <option value="" disabled>
                — pilih —
              </option>
              {TRANSFER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-sm">
          <span className="block text-gray-600 mb-1">Nominal (Rp)</span>
          <input name="amount" inputMode="numeric" required defaultValue={nominal} className={input} />
        </label>
        {vendorPrefill ? (
          // Always the account in Data Vendor (the server ignores any other), so it is shown, not typed.
          <div className="text-sm sm:col-span-2">
            <span className="block text-gray-600 mb-1">Rekening tujuan (dari Data Vendor)</span>
            {vendorPrefill.bankAccount ? (
              <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-gray-900">
                {vendorPrefill.bankName} <span className="font-mono">{vendorPrefill.bankAccount}</span>
                {vendorPrefill.bankHolder && ` a.n. ${vendorPrefill.bankHolder}`}
              </p>
            ) : (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">Belum ada rekening. Lengkapi dulu di Data Vendor.</p>
            )}
            <Link href="/admin/cash/vendor" className="mt-1 inline-block text-xs text-green-700 hover:underline">
              Ubah di Data Vendor →
            </Link>
          </div>
        ) : (
          <>
            <label className="text-sm">
              <span className="block text-gray-600 mb-1">Penerima</span>
              <input name="payeeName" required maxLength={120} placeholder="mis. UD Makmur Jaya" className={input} />
            </label>
            <label className="text-sm">
              <span className="block text-gray-600 mb-1">Bank tujuan</span>
              <input name="bankName" required maxLength={60} placeholder="BCA / BRI / Mandiri" className={input} />
            </label>
            <label className="text-sm">
              <span className="block text-gray-600 mb-1">No. rekening</span>
              <input name="bankAccount" required inputMode="numeric" maxLength={30} className={`${input} font-mono`} />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="block text-gray-600 mb-1">Atas nama</span>
              <input name="bankHolder" maxLength={100} className={input} />
            </label>
          </>
        )}
        <label className="text-sm sm:col-span-2">
          <span className="block text-gray-600 mb-1">Untuk apa</span>
          <textarea
            name="purpose"
            rows={2}
            required
            maxLength={1000}
            defaultValue={vendorPrefill ? `Pelunasan hutang tempo ${vendorPrefill.name}` : ""}
            className={input}
          />
        </label>
        <div className="sm:col-span-2">
          <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-5 py-2 text-sm disabled:opacity-60">
            Ajukan transfer
          </SubmitButton>
        </div>
      </ActionForm>
    </section>
  );

  const detail = (r: PaymentRequestRow) => (
    <div className="text-sm space-y-0.5">
      <p className="font-semibold text-gray-900">
        {r.kind === "kas" ? "💵 Kas harian" : "🏦 Transfer"} {formatIDR(r.amount)}
        <span className="ml-2 text-xs font-normal text-gray-500">{r.number}</span>
      </p>
      {r.kind === "kas" ? (
        <p className="text-gray-600">
          Untuk {r.forDate ? formatWibDate(toWibDate(r.forDate)) : "-"} · ke {(r.toAccountId && accountName.get(r.toAccountId)) ?? "-"}
        </p>
      ) : (
        <p className="text-gray-600">
          Ke <strong>{r.payeeName}</strong> · {r.bankName} <span className="font-mono">{r.bankAccount}</span>
          {r.bankHolder && ` a.n. ${r.bankHolder}`}
          {r.category && <span className="text-gray-400"> · {r.category}</span>}
          {r.vendorKey && <span className="text-gray-400"> · bayar hutang vendor</span>}
        </p>
      )}
      <p className="whitespace-pre-line text-gray-700">{r.purpose}</p>
      <p className="text-xs text-gray-400">
        Diajukan {r.requestedBy ?? "-"} · {formatWibDate(toWibDate(r.createdAt))}
        {r.decidedBy && r.status !== "dibatalkan" && ` · disetujui/diputus ${r.decidedBy}`}
        {r.decisionNote && ` · "${r.decisionNote}"`}
      </p>
      {warnings.has(r.id) && (
        <div role="alert" className="!mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-800">
          <p className="font-semibold">⚠ Periksa rekening sebelum transfer</p>
          <ul className="list-disc pl-5">
            {warnings.get(r.id)!.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs">Pastikan ke vendor lewat nomor telepon yang sudah Anda kenal, bukan nomor dari pengajuan atau pesan yang baru masuk.</p>
        </div>
      )}
    </div>
  );

  const completeForm = (r: PaymentRequestRow) => (
    <ActionForm action={completePaymentRequest.bind(null, r.id)} className="grid gap-2 sm:grid-cols-4 items-end">
      <label className="text-sm">
        <span className="block text-gray-600 mb-1">{r.kind === "kas" ? "Diambil dari" : "Ditransfer dari bank"}</span>
        <select name="fromAccountId" className={input} defaultValue="">
          <option value="" disabled>
            — pilih —
          </option>
          {active
            .filter((a) => (r.kind === "kas" ? a.id !== r.toAccountId : a.type !== "tunai"))
            .map((a) => (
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
        <span className="block text-gray-600 mb-1">Catatan / no. referensi</span>
        <input name="doneNote" maxLength={300} placeholder="opsional" className={input} />
      </label>
      <SubmitButton className="bg-green-700 hover:bg-green-800 text-white font-semibold rounded-lg px-4 py-2 text-sm disabled:opacity-60">
        {r.status === "diajukan" ? "Setujui & " : ""}
        {r.kind === "kas" ? "sudah diserahkan" : "sudah ditransfer"}
      </SubmitButton>
    </ActionForm>
  );

  return (
    <div>
      <FinanceTabs active="requests" query="" />
      <details className="mb-4 text-sm text-gray-600">
        <summary className="cursor-pointer text-green-700">Alurnya</summary>
        <ol className="mt-2 list-decimal pl-5 space-y-1">
          <li>Keuangan (atau admin) mengajukan: kas harian tunai untuk besok, atau transfer bank (nominal, bank, no. rekening).</li>
          <li>Direktur menyetujui atau menolak (dengan alasan).</li>
          <li>Direktur mentransfer / menyerahkan uangnya, lalu klik &quot;sudah ditransfer&quot; dan memilih bank yang dipakai.</li>
          <li>Otomatis tercatat: hutang vendor berkurang atau pengeluaran masuk Kas; kas harian masuk ke akun kas Keuangan.</li>
          <li>Admin &amp; Keuangan melihat statusnya di sini (bank, tanggal, oleh siapa) dan mengabari vendor.</li>
        </ol>
      </details>

      {approved.length + waiting.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 max-w-md">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-xs text-amber-800">Menunggu persetujuan</p>
            <p className="text-lg font-bold text-amber-900">{waiting.length}</p>
          </div>
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
            <p className="text-xs text-blue-700">Disetujui, belum ditransfer</p>
            <p className="text-lg font-bold text-blue-900">{approved.length}</p>
          </div>
        </div>
      )}

      {canRequest && <div className="grid gap-4 lg:grid-cols-2 mb-8">{transferFirst ? [transferForm, kasForm] : [kasForm, transferForm]}</div>}

      <section className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Menunggu persetujuan Direktur ({waiting.length})</h2>
        {waiting.length === 0 ? (
          <p className="text-sm text-gray-500">Tidak ada.</p>
        ) : (
          <div className="space-y-3">
            {waiting.map((r) => (
              <div key={r.id} className="bg-white rounded-xl border border-amber-200 p-4 space-y-3">
                {detail(r)}
                {approver ? (
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    {completeForm(r)}
                    <div className="flex flex-wrap gap-3">
                      <ActionForm action={decidePaymentRequest.bind(null, r.id, true)} className="flex items-end gap-2">
                        <input name="note" maxLength={300} placeholder="catatan (opsional)" className={`${input} w-56`} />
                        <SubmitButton className="rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-60">
                          Setujui (transfer nanti)
                        </SubmitButton>
                      </ActionForm>
                      <ActionForm action={decidePaymentRequest.bind(null, r.id, false)} className="flex items-end gap-2">
                        <input name="note" maxLength={300} placeholder="alasan ditolak" className={`${input} w-56`} />
                        <SubmitButton className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                          Tolak
                        </SubmitButton>
                      </ActionForm>
                    </div>
                  </div>
                ) : (
                  canRequest &&
                  (user.role === "admin" || r.requestedById === user.id) && (
                    <DeleteButton
                      action={cancelPaymentRequest.bind(null, r.id)}
                      confirmMessage={`Batalkan pengajuan ${r.number}?`}
                      className="text-xs text-gray-400 hover:text-red-600 hover:underline"
                    >
                      Batalkan pengajuan
                    </DeleteButton>
                  )
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">Disetujui, menunggu ditransfer ({approved.length})</h2>
        {approved.length === 0 ? (
          <p className="text-sm text-gray-500">Tidak ada.</p>
        ) : (
          <div className="space-y-3">
            {approved.map((r) => (
              <div key={r.id} className="bg-white rounded-xl border border-blue-200 p-4 space-y-3">
                {detail(r)}
                {approver && <div className="border-t border-gray-100 pt-3">{completeForm(r)}</div>}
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
                  <th className="px-4 py-2 font-medium">Jenis / tujuan</th>
                  <th className="px-4 py-2 font-medium text-right">Nominal</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Diproses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {history.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-500">{r.number}</td>
                    <td className="px-4 py-2">
                      {r.kind === "kas" ? "Kas harian" : `Transfer ke ${r.payeeName ?? "-"}`}
                      <span className="block text-xs text-gray-400">{r.purpose.split("\n")[0].slice(0, 80)}</span>
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{formatIDR(r.amount)}</td>
                    <td className="px-4 py-2">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS[r.status]?.className ?? ""}`}>{STATUS[r.status]?.label ?? r.status}</span>
                      {r.decisionNote && <span className="block text-xs text-gray-500">&quot;{r.decisionNote}&quot;</span>}
                    </td>
                    <td className="px-4 py-2 text-gray-600 whitespace-nowrap">
                      {r.status === "selesai" ? (
                        <>
                          {r.kind === "kas" ? "Diserahkan" : "Ditransfer"} {r.paidDate ? formatWibDate(toWibDate(r.paidDate)) : ""}
                          <span className="block text-xs">
                            lewat <strong>{(r.fromAccountId && accountName.get(r.fromAccountId)) ?? "-"}</strong> · {r.doneBy}
                          </span>
                          {r.doneNote && <span className="block text-xs text-gray-400">{r.doneNote}</span>}
                        </>
                      ) : (
                        <span className="text-xs">{r.decidedBy ?? "-"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
