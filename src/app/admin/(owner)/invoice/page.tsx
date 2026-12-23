import Link from "next/link";
import { requirePermission } from "@/actions/auth";
import { getInvoices } from "@/actions/invoices";
import { can } from "@/lib/roles";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice | Hunay Admin" };

/** All invoices: number, buyer, total, due date and paid / unpaid / overdue / cancelled. */
export default async function InvoicesPage() {
  const user = await requirePermission("viewFinance");
  const invoices = await getInvoices();
  const today = toWibDate(new Date());
  const state = (i: (typeof invoices)[number]) => {
    if (i.status === "batal") return { label: "Batal", className: "bg-gray-100 text-gray-500" };
    if (i.paid) return { label: "Lunas", className: "bg-green-100 text-green-700" };
    if (toWibDate(i.dueDate) < today) return { label: "Lewat jatuh tempo", className: "bg-red-100 text-red-700" };
    return { label: "Belum lunas", className: "bg-amber-100 text-amber-800" };
  };
  const open = invoices.filter((i) => i.status === "aktif" && !i.paid);

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">Invoice</h1>
        {can(user.role, "manageInvoices") && (
          <Link href="/admin/invoice/new" className="px-4 py-2 rounded-lg bg-green-700 text-sm font-semibold text-white hover:bg-green-800">
            + Buat invoice
          </Link>
        )}
      </div>
      <p className="text-sm text-gray-500 mb-5">
        Tagihan resmi untuk pembeli (reseller, B2B, pesanan besar), dibuat dari pesanan. Status lunas mengikuti tanda Lunas di
        pesanannya. Penawaran harga sebelum pesanan dibuat di{" "}
        <Link href="/admin/quotation" className="text-green-700 underline">
          Quotation
        </Link>
        .
      </p>

      {open.length > 0 && (
        <p className="mb-4 text-sm text-gray-700">
          Belum lunas: <strong>{open.length} invoice</strong> · {formatIDR(open.reduce((t, i) => t + i.total, 0))}
        </p>
      )}

      {invoices.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada invoice.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-left">
              <tr>
                <th className="px-4 py-2 font-medium">No.</th>
                <th className="px-4 py-2 font-medium">Tanggal</th>
                <th className="px-4 py-2 font-medium">Kepada</th>
                <th className="px-4 py-2 font-medium text-right">Total</th>
                <th className="px-4 py-2 font-medium">Jatuh tempo</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {invoices.map((i) => {
                const st = state(i);
                return (
                  <tr key={i.id} className={i.status === "batal" ? "text-gray-400" : ""}>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <Link href={`/admin/invoice/${i.number}`} className="font-mono text-green-700 hover:underline">
                        {i.number}
                      </Link>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">{formatWibDate(toWibDate(i.issueDate))}</td>
                    <td className="px-4 py-2">
                      {i.customerName}
                      {i.company && <span className="block text-xs text-gray-400">{i.company}</span>}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">{formatIDR(i.total)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{formatWibDate(toWibDate(i.dueDate))}</td>
                    <td className="px-4 py-2">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${st.className}`}>{st.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
