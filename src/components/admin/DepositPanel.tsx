import { deleteInstallment, recordInstallment, setTempo } from "@/actions/deposits";
import { formatIDR } from "@/lib/currency";
import { dpRequired } from "@/lib/deposit";
import { formatWibDate, toWibDate } from "@/lib/period";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import DeleteButton from "@/components/admin/DeleteButton";

type Installment = { id: string; amount: number; paidAt: Date; paidBy: string | null; note: string | null };

const input = "border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * Reseller / B2B order: DP and part payments, what is still open, and whether it may ship before
 * it is paid in full (tempo). Status rules: DP >= dpPercent before Diproses, Lunas (or tempo)
 * before Dikirim.
 */
export default function DepositPanel({
  order,
  paid,
  installments,
  dpPercent,
  accounts,
  canRecord,
  isAdmin,
}: {
  order: { id: string; total: number; platformFee: number; status: string; allowTempo: boolean | null; tempoBy: string | null };
  paid: boolean;
  installments: Installment[];
  dpPercent: number;
  accounts: { id: string; name: string }[];
  canRecord: boolean;
  isAdmin: boolean;
}) {
  if (order.status === "batal") return null;
  const due = Math.max(order.total - order.platformFee, 0);
  const sofar = installments.reduce((s, i) => s + i.amount, 0);
  const open = Math.max(due - sofar, 0);
  const need = dpRequired(due, dpPercent);
  const today = toWibDate(new Date());

  const state = paid
    ? { text: "Lunas: boleh dikirim", className: "bg-green-50 text-green-800 border-green-200" }
    : order.allowTempo
      ? { text: `Tempo diizinkan${order.tempoBy ? ` oleh ${order.tempoBy}` : ""}: boleh dikirim, sisa ${formatIDR(open)} dibayar paling lambat jatuh tempo invoice`, className: "bg-blue-50 text-blue-800 border-blue-200" }
      : sofar >= need
        ? { text: `DP cukup: boleh Diproses. Dikirim setelah lunas (sisa ${formatIDR(open)})`, className: "bg-amber-50 text-amber-800 border-amber-200" }
        : { text: `Menunggu DP minimal ${dpPercent}% (${formatIDR(need)}) sebelum Diproses`, className: "bg-red-50 text-red-700 border-red-200" };

  return (
    <div className={`mt-3 rounded-lg border p-3 text-sm ${state.className}`}>
      <p className="font-semibold">{state.text}</p>
      <p className="mt-1 text-xs">
        Tagihan {formatIDR(due)} · dibayar {formatIDR(paid ? due : sofar)}
        {!paid && ` · sisa ${formatIDR(open)}`}
      </p>
      {installments.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs">
          {installments.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2">
              <span>
                {formatWibDate(toWibDate(i.paidAt))} · {formatIDR(i.amount)}
                {i.note && ` · ${i.note}`}
                {i.paidBy && ` · dicatat ${i.paidBy}`}
              </span>
              {isAdmin && !paid && (
                <DeleteButton
                  action={deleteInstallment.bind(null, i.id)}
                  confirmMessage={`Hapus pembayaran ${formatIDR(i.amount)}?`}
                  className="text-red-600 hover:underline"
                >
                  hapus
                </DeleteButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canRecord && !paid && (
        <>
          <ActionForm action={recordInstallment.bind(null, order.id)} className="mt-3 flex flex-wrap items-end gap-2">
            <label>
              <span className="block text-xs mb-1">Jumlah dibayar</span>
              <input name="amount" type="number" min={1} max={open} step={1} required defaultValue={sofar >= need ? open : need - sofar} className={`w-32 ${input}`} />
            </label>
            <label>
              <span className="block text-xs mb-1">Tanggal</span>
              <input name="date" type="date" required max={today} defaultValue={today} className={input} />
            </label>
            <label>
              <span className="block text-xs mb-1">Masuk ke akun</span>
              <select name="accountId" required defaultValue="" className={input}>
                <option value="">— pilih —</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex-1 min-w-32">
              <span className="block text-xs mb-1">Catatan</span>
              <input name="note" maxLength={200} placeholder="mis. DP transfer BCA" className={`w-full ${input}`} />
            </label>
            <SubmitButton className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800 disabled:opacity-60">
              Catat pembayaran
            </SubmitButton>
          </ActionForm>
          <form action={setTempo.bind(null, order.id, !order.allowTempo)} className="mt-2">
            <button type="submit" className="text-xs underline">
              {order.allowTempo ? "Cabut izin tempo (dikirim hanya setelah lunas)" : "Izinkan kirim sebelum lunas (tempo)"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
