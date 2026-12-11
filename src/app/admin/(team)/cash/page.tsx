import FinanceTabs from "@/components/admin/FinanceTabs";
import { entryText, flowGroup, type CashType, type FlowGroup } from "@/lib/cash";
import { getCurrentUser } from "@/actions/auth";
import { deleteCashEntry, getCashRows, getMyCashEntries, getTransfers, type CashRow } from "@/actions/cash";
import { addTransfer, deleteTransfer, getAccounts, getDefaults } from "@/actions/accounts";
import { accountIcon } from "@/lib/accounts";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import Link from "next/link";
import CashEntryForm from "@/components/admin/CashEntryForm";
import DeleteButton from "@/components/admin/DeleteButton";
import PeriodPicker, { periodQuery } from "@/components/admin/PeriodPicker";
import { formatIDR as rupiah } from "@/lib/currency";
import { formatWibDate as fmt, resolvePeriod, toWibDate } from "@/lib/period";
import { prisma } from "@/lib/prisma";

/** Active vendors from Data vendor, picked in the Pengeluaran table (with their details). */
const recentVendors = async () =>
  prisma.vendor.findMany({
    where: { isActive: true },
    select: { name: true, contactPerson: true, phone: true, paymentTerms: true, bankName: true, bankAccount: true, bankHolder: true },
    orderBy: { name: "asc" },
  });

/** Products a Barang dagangan purchase can restock: sold on a website or at the POS. */
const tradeProducts = async () =>
  (
    await prisma.product.findMany({
      where: { OR: [{ isActive: true }, { showInPos: true }] },
      select: { nameId: true, price: true },
      orderBy: { nameId: "asc" },
    })
  ).map((p) => ({ name: p.nameId, price: p.price }));

/** Raw materials and packaging a purchase can be added to. */
const stockOptions = () =>
  prisma.material.findMany({
    where: { isActive: true, kind: { in: ["bahan_baku", "kemasan"] } },
    select: { id: true, name: true, kind: true, unit: true },
    orderBy: { name: "asc" },
  });

export const dynamic = "force-dynamic";
export const metadata = { title: "Kas · Keuangan | Hunay Admin" };

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; akun?: string; view?: string }>;
}) {
  // The (team) layout already signed the user in; employees only record entries.
  const user = await getCurrentUser();
  if (user?.role !== "admin") return <StaffCash />;

  const { period = "month", from, to, akun, view: viewParam } = await searchParams;
  const view: View = viewParam === "buku" || viewParam === "arus" ? viewParam : "catat";
  const range = resolvePeriod(period, from, to);
  const [{ rows: bookRows, localOk }, materials, accounts, transfers, defaults, vendors] = await Promise.all([
    getCashRows(range.end),
    stockOptions(),
    getAccounts(),
    getTransfers(range.end),
    getDefaults(),
    recentVendors(),
  ]);
  const trade = await tradeProducts();
  const accountName = new Map(accounts.map((a) => [a.id, `${accountIcon(a.type)} ${a.name}`]));
  const selected = accounts.find((a) => a.id === akun);

  // Balance per account at the end of the period (transfers move money between them).
  const balances = new Map<string | null, number>();
  const addTo = (id: string | null, v: number) => balances.set(id, (balances.get(id) ?? 0) + v);
  for (const r of bookRows) addTo(r.accountId, r.type === "in" ? r.amount : -r.amount);
  for (const t of transfers) {
    addTo(t.fromId, -t.amount);
    addTo(t.toId, t.amount);
  }
  const unassigned = bookRows.some((r) => r.accountId === null) ? (balances.get(null) ?? 0) : null;

  // One account: its own rows plus its transfers. All accounts: transfers cancel out, so they are left out.
  const transferRows: CashRow[] = selected
    ? transfers
        .filter((t) => t.fromId === selected.id || t.toId === selected.id)
        .map((t) => {
          const out = t.fromId === selected.id;
          const other = accountName.get(out ? t.toId : t.fromId) ?? "akun lain";
          return {
            key: `transfer:${t.id}`,
            date: t.date,
            type: out ? ("out" as const) : ("in" as const),
            category: TRANSFER,
            description: [`${out ? "ke" : "dari"} ${other}`, t.note, t.createdBy && `oleh ${t.createdBy}`].filter(Boolean).join(" · "),
            amount: t.amount,
            accountId: selected.id,
            transferId: t.id,
          };
        })
    : [];
  const all = selected
    ? [...bookRows.filter((r) => r.accountId === selected.id), ...transferRows].sort((a, b) => a.date.getTime() - b.date.getTime())
    : bookRows;

  const signed = (r: { type: string; amount: number }) => (r.type === "in" ? r.amount : -r.amount);
  const opening = all.filter((r) => r.date < range.start).reduce((s, r) => s + signed(r), 0);
  const rows = all.filter((r) => r.date >= range.start);
  // Income / expense views leave transfers out: they are neither.
  const flowRows = rows.filter((r) => !r.transferId);
  const cashIn = rows.filter((r) => r.type === "in").reduce((s, r) => s + r.amount, 0);
  const cashOut = rows.filter((r) => r.type === "out").reduce((s, r) => s + r.amount, 0);
  const closing = opening + cashIn - cashOut;

  const byCategory = (type: "in" | "out") => {
    const map = new Map<string, number>();
    for (const r of flowRows) if (r.type === type) map.set(r.category, (map.get(r.category) ?? 0) + r.amount);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  };

  const ledger = rows.reduce<((typeof rows)[number] & { balance: number })[]>(
    (acc, r) => [...acc, { ...r, balance: (acc.at(-1)?.balance ?? opening) + signed(r) }],
    [],
  );

  const qs = periodQuery(period, range.from, range.to);
  const akunHref = (id?: string) => `/admin/cash?${qs}${id ? `&akun=${id}` : ""}${view !== "catat" ? `&view=${view}` : ""}`;
  const viewHref = (v: View) => `/admin/cash?${qs}${selected ? `&akun=${selected.id}` : ""}${v !== "catat" ? `&view=${v}` : ""}`;
  const activeAccounts = accounts.filter((a) => a.isActive);

  return (
    <div>
      <FinanceTabs active="cash" query={qs} />
      <details className="mb-4 text-sm text-gray-500">
        <summary className="cursor-pointer text-green-700">Bagaimana kas dihitung?</summary>
        <p className="mt-2">
        Kas masuk dari pesanan dihitung otomatis saat pesanan ditandai Lunas
        (menurut tanggal ditandai); pesanan Batal tidak dihitung. Pesanan bawanghunay.com dihitung sebesar total transfer
        pembeli (termasuk ongkir), jadi ongkir yang dibayar ke kurir dicatat sebagai pengeluaran &quot;Ongkir&quot;. Kanal lain
        dihitung dari harga barang × jumlah. Pengeluaran dan pemasukan lain dicatat di tab Catat.
        </p>
      </details>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi pembayarannya belum ikut dihitung.
        </div>
      )}

      <PeriodPicker path="/admin/cash" period={period} from={range.from} to={range.to} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat label={`Saldo akhir · ${fmt(range.to)}`} value={rupiah(closing)} className={closing < 0 ? "text-red-600" : ""} big />
        <Stat label="Kas masuk" value={rupiah(cashIn)} className="text-green-700" />
        <Stat label="Kas keluar" value={rupiah(cashOut)} className="text-red-600" />
        <Stat label={`Saldo awal · ${fmt(range.from)}`} value={rupiah(opening)} />
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h2 className="text-sm font-semibold text-gray-700">Saldo per akun</h2>
        <span className="flex gap-4">
          <Link href="/admin/cash/vendor" className="text-sm text-green-700 hover:underline">
            Data vendor →
          </Link>
          <Link href="/admin/cash/akun" className="text-sm text-green-700 hover:underline">
            Kelola akun kas & bank / QRIS →
          </Link>
        </span>
      </div>
      {accounts.length === 0 ? (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Kas dan bank belum dipisah. Tambahkan akun (mis. Kas Toko dan rekening bank) di{" "}
          <Link href="/admin/cash/akun" className="underline">
            Kelola akun
          </Link>{" "}
          untuk melihat saldo masing-masing.
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 mb-6">
          <AccountCard href={akunHref()} label="Semua akun" value={[...balances.values()].reduce((a, b) => a + b, 0)} active={!selected} />
          {accounts
            .filter((a) => a.isActive || balances.get(a.id))
            .map((a) => (
              <AccountCard
                key={a.id}
                href={akunHref(a.id)}
                label={accountName.get(a.id)!}
                sub={[a.bankName, a.accountNumber].filter(Boolean).join(" ")}
                value={balances.get(a.id) ?? 0}
                active={selected?.id === a.id}
              />
            ))}
          {unassigned !== null && (
            <AccountCard href="/admin/cash/akun" label="⚠ Belum ada akun" sub="atur di Kelola akun" value={unassigned} active={false} />
          )}
        </div>
      )}
      {selected && (
        <p className="mb-3 text-sm font-medium text-gray-800">
          Menampilkan akun <strong>{accountName.get(selected.id)}</strong> saja.{" "}
          <Link href={akunHref()} className="text-green-700 hover:underline">
            Tampilkan semua
          </Link>
        </p>
      )}

      <nav className="flex gap-1 mb-4 rounded-lg bg-gray-100 p-1 w-fit text-sm font-semibold" aria-label="Tampilan kas">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={viewHref(v.key)}
            aria-current={view === v.key ? "page" : undefined}
            className={`rounded-md px-4 py-1.5 ${view === v.key ? "bg-white text-green-800 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {view === "catat" && (
        <>
      <CashEntryForm
        isAdmin
        today={toWibDate(new Date())}
        materials={materials}
        accounts={activeAccounts.map((a) => ({ id: a.id, name: accountName.get(a.id)! }))}
        defaultAccountId={selected?.id ?? defaults.manual}
        vendors={vendors}
        tradeProducts={trade}
      />
      {activeAccounts.length >= 2 && (
        <details className="mb-6">
          <summary className="cursor-pointer text-sm font-semibold text-green-700">⇄ Pindah dana antar akun (setor tunai ke bank, tarik ATM, …)</summary>
          <ActionForm action={addTransfer} className="mt-3 bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-end gap-3">
            <label>
              <span className="block text-xs text-gray-500 mb-1">Dari</span>
              <select name="fromId" required defaultValue={defaults.tunai ?? ""} className={small}>
                <option value="">— pilih —</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{accountName.get(a.id)}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="block text-xs text-gray-500 mb-1">Ke</span>
              <select name="toId" required defaultValue="" className={small}>
                <option value="">— pilih —</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{accountName.get(a.id)}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="block text-xs text-gray-500 mb-1">Jumlah (Rp)</span>
              <input name="amount" type="number" min={1} required className={`${small} w-36`} />
            </label>
            <label>
              <span className="block text-xs text-gray-500 mb-1">Tanggal</span>
              <input name="date" type="date" required defaultValue={toWibDate(new Date())} max={toWibDate(new Date())} className={small} />
            </label>
            <label className="flex-1 min-w-40">
              <span className="block text-xs text-gray-500 mb-1">Keterangan</span>
              <input name="note" maxLength={200} placeholder="mis. setor penjualan minggu ini" className={`${small} w-full`} />
            </label>
            <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
              Simpan
            </SubmitButton>
          </ActionForm>
        </details>
      )}
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="text-lg font-semibold text-gray-900">Transaksi terakhir</h2>
        {ledger.length > 10 && (
          <Link href={viewHref("buku")} className="text-sm text-green-700 hover:underline">
            Lihat semua ({ledger.length}) →
          </Link>
        )}
      </div>
      <Ledger rows={ledger.slice(-10).reverse()} showAccount={!selected && accounts.length > 0} accountName={accountName} />
        </>
      )}

      {view === "arus" && (
        <>
      <h2 className="text-lg font-semibold text-gray-900 mb-1">Arus Kas</h2>
      <p className="text-sm text-gray-500 mb-3">
        Dari mana uang datang dan ke mana perginya, dikelompokkan menjadi operasi (jualan dan biaya sehari-hari), investasi
        (beli peralatan/mesin), dan pendanaan (modal, pinjaman, prive).
      </p>
      <CashFlow rows={flowRows} opening={opening} closing={closing} transfersNet={selected ? transferRows.filter((r) => r.date >= range.start).reduce((s, r) => s + (r.type === "in" ? r.amount : -r.amount), 0) : 0} />

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        <CategoryTable title="Kas masuk per kategori" rows={byCategory("in")} className="text-green-700" />
        <CategoryTable title="Kas keluar per kategori" rows={byCategory("out")} className="text-red-600" />
      </div>
        </>
      )}

      {view === "buku" && (
        <>
      <h2 className="text-lg font-semibold text-gray-900 mb-3">Buku kas</h2>
      {ledger.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">
          Belum ada transaksi pada periode ini.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                {!selected && accounts.length > 0 && <th className="px-4 py-3 font-medium">Akun</th>}
                <th className="px-4 py-3 font-medium text-right">Masuk</th>
                <th className="px-4 py-3 font-medium text-right">Keluar</th>
                <th className="px-4 py-3 font-medium text-right">Saldo</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              <tr className="bg-gray-50/50">
                <td className="px-4 py-3 text-gray-500" colSpan={!selected && accounts.length > 0 ? 6 : 5}>
                  Saldo awal
                </td>
                <td className="px-4 py-3 text-right font-semibold">{rupiah(opening)}</td>
                <td />
              </tr>
              {ledger.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{fmt(toWibDate(r.date))}</td>
                  <td className="px-4 py-3 text-gray-900">{r.category}</td>
                  <td className="px-4 py-3 text-gray-600">{r.description}</td>
                  {!selected && accounts.length > 0 && (
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                      {r.accountId ? (accountName.get(r.accountId) ?? "—") : <span className="text-amber-700">belum ada</span>}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right text-green-700">{r.type === "in" ? rupiah(r.amount) : ""}</td>
                  <td className="px-4 py-3 text-right text-red-600">{r.type === "out" ? rupiah(r.amount) : ""}</td>
                  <td className={`px-4 py-3 text-right font-semibold ${r.balance < 0 ? "text-red-600" : ""}`}>{rupiah(r.balance)}</td>
                  <td className="px-4 py-3 text-right">
                    {r.transferId && (
                      <DeleteButton
                        action={deleteTransfer.bind(null, r.transferId)}
                        confirmMessage={`Hapus pindah dana ${rupiah(r.amount)}?`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Hapus
                      </DeleteButton>
                    )}
                    {r.entryId && (
                      <DeleteButton
                        action={deleteCashEntry.bind(null, r.entryId)}
                        confirmMessage={`Hapus transaksi ${r.category} ${rupiah(r.amount)}?`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Hapus
                      </DeleteButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </div>
  );
}

type View = "catat" | "buku" | "arus";
const VIEWS: { key: View; label: string }[] = [
  { key: "catat", label: "Catat" },
  { key: "buku", label: "Buku Kas" },
  { key: "arus", label: "Arus Kas" },
];

/** Compact list of the latest transactions (newest first) under the entry form. */
function Ledger({
  rows,
  showAccount,
  accountName,
}: {
  rows: (CashRow & { balance: number })[];
  showAccount: boolean;
  accountName: Map<string, string>;
}) {
  if (rows.length === 0)
    return <div className="bg-white rounded-xl border border-gray-200 p-6 text-center text-sm text-gray-500">Belum ada transaksi pada periode ini.</div>;
  return (
    <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
      {rows.map((r) => (
        <div key={r.key} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
          <div className="min-w-0">
            <p className="text-gray-900">
              <span className="text-gray-500">{fmt(toWibDate(r.date))}</span> · {r.category}
            </p>
            <p className="text-xs text-gray-500 truncate">
              {[r.description, showAccount && r.accountId && accountName.get(r.accountId)].filter(Boolean).join(" · ")}
            </p>
          </div>
          <p className={`whitespace-nowrap font-semibold ${r.type === "in" ? "text-green-700" : "text-red-600"}`}>
            {r.type === "in" ? "+" : "−"}
            {rupiah(r.amount)}
          </p>
        </div>
      ))}
    </div>
  );
}

async function StaffCash() {
  const [entries, materials, accounts, defaults, vendors] = await Promise.all([
    getMyCashEntries(),
    stockOptions(),
    getAccounts(),
    getDefaults(),
    recentVendors(),
  ]);
  const trade = await tradeProducts();
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Catat Kas</h1>
      <p className="text-sm text-gray-500 mb-4">
        Satu baris = satu catatan uang keluar atau masuk. Pembelian bahan baku, kemasan dan barang dagangan langsung menambah stok
        (pilih barang yang sudah ada; barang baru dibuat oleh admin). Penjualan dari pesanan tidak perlu dicatat. Salah catat? Hubungi
        admin untuk menghapusnya.
      </p>
      <CashEntryForm
        isAdmin={false}
        today={toWibDate(new Date())}
        materials={materials}
        accounts={accounts.filter((a) => a.isActive).map((a) => ({ id: a.id, name: `${accountIcon(a.type)} ${a.name}` }))}
        defaultAccountId={defaults.manual}
        vendors={vendors}
        tradeProducts={trade}
      />

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Catatan saya</h2>
      {entries.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada catatan.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Tanggal</th>
                <th className="px-4 py-3 font-medium">Kategori</th>
                <th className="px-4 py-3 font-medium">Keterangan</th>
                <th className="px-4 py-3 font-medium text-right">Masuk</th>
                <th className="px-4 py-3 font-medium text-right">Keluar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{fmt(toWibDate(e.date))}</td>
                  <td className="px-4 py-3 text-gray-900">{e.category}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {entryText(e)}
                    {e.dueDate && (
                      <span className="ml-1 text-xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                        tempo, jatuh tempo {fmt(toWibDate(e.dueDate))}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-green-700">{e.type === "in" ? rupiah(e.amount) : ""}</td>
                  <td className="px-4 py-3 text-right text-red-600">{e.type === "out" ? rupiah(e.amount) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const TRANSFER = "Pindah dana";
const small = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

function AccountCard({ href, label, sub, value, active }: { href: string; label: string; sub?: string; value: number; active: boolean }) {
  return (
    <Link
      href={href}
      className={`block rounded-xl border p-4 transition ${active ? "border-green-700 bg-green-50 ring-2 ring-green-700/20" : "border-gray-200 bg-white hover:border-green-600"}`}
    >
      <p className="text-sm text-gray-600 truncate">{label}</p>
      {sub && <p className="text-xs text-gray-400 truncate">{sub}</p>}
      <p className={`text-xl font-bold mt-1 ${value < 0 ? "text-red-600" : "text-gray-900"}`}>{rupiah(value)}</p>
    </Link>
  );
}

function Stat({ label, value, className = "", big = false }: { label: string; value: string; className?: string; big?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${big ? "border-green-700 bg-green-50" : "border-gray-200 bg-white"}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`${big ? "text-2xl" : "text-xl"} font-bold text-gray-900 mt-1 ${className}`}>{value}</p>
    </div>
  );
}

function CategoryTable({ title, rows, className }: { title: string; rows: [string, number][]; className: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <h3 className="px-4 py-3 bg-gray-50 text-sm font-medium text-gray-600">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-gray-400">—</p>
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y divide-gray-100">
            {rows.map(([category, amount]) => (
              <tr key={category}>
                <td className="px-4 py-2 text-gray-900">{category}</td>
                <td className={`px-4 py-2 text-right font-semibold ${className}`}>{rupiah(amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const FLOW_SECTIONS: { group: FlowGroup; title: string; net: string }[] = [
  { group: "operasi", title: "Kegiatan operasi", net: "Kas bersih dari operasi" },
  { group: "investasi", title: "Kegiatan investasi", net: "Kas bersih dari investasi" },
  { group: "pendanaan", title: "Kegiatan pendanaan", net: "Kas bersih dari pendanaan" },
];

/** Cash flow statement for the period: per group, cash in and out by category, then the net. */
function CashFlow({
  rows,
  opening,
  closing,
  transfersNet = 0,
}: {
  rows: { type: "in" | "out"; category: string; amount: number }[];
  opening: number;
  closing: number;
  /** One account's view: net money moved in from / out to other accounts. */
  transfersNet?: number;
}) {
  const lines = (group: FlowGroup) => {
    const map = new Map<string, number>();
    for (const r of rows) {
      if (flowGroup(r.type as CashType, r.category) !== group) continue;
      const key = `${r.type === "in" ? "Masuk" : "Keluar"}: ${r.category}`;
      map.set(key, (map.get(key) ?? 0) + (r.type === "in" ? r.amount : -r.amount));
    }
    // Cash in first, then the biggest amounts
    return [...map.entries()].sort((a, b) => (b[1] > 0 ? 1 : 0) - (a[1] > 0 ? 1 : 0) || Math.abs(b[1]) - Math.abs(a[1]));
  };
  const nets = FLOW_SECTIONS.map((s) => lines(s.group).reduce((sum, [, v]) => sum + v, 0));
  const change = nets.reduce((a, b) => a + b, 0) + transfersNet;
  const money = (v: number) => (v < 0 ? `(${rupiah(-v)})` : rupiah(v));

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto mb-8">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-gray-100">
          <tr>
            <td className="px-4 py-2 font-semibold text-gray-900">Saldo kas awal periode</td>
            <td className="px-4 py-2 text-right font-semibold">{money(opening)}</td>
          </tr>
          {FLOW_SECTIONS.map((s, i) => {
            const ls = lines(s.group);
            return [
              <tr key={`${s.group}-h`} className="bg-gray-50">
                <td colSpan={2} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {s.title}
                </td>
              </tr>,
              ...(ls.length === 0
                ? [
                    <tr key={`${s.group}-empty`}>
                      <td className="px-4 py-2 pl-8 text-gray-400">—</td>
                      <td />
                    </tr>,
                  ]
                : ls.map(([label, v]) => (
                    <tr key={`${s.group}-${label}`}>
                      <td className="px-4 py-2 pl-8 text-gray-700">{label}</td>
                      <td className={`px-4 py-2 text-right ${v < 0 ? "text-red-600" : "text-green-700"}`}>{money(v)}</td>
                    </tr>
                  ))),
              <tr key={`${s.group}-net`}>
                <td className="px-4 py-2 font-semibold text-gray-900">{s.net}</td>
                <td className={`px-4 py-2 text-right font-semibold ${nets[i] < 0 ? "text-red-600" : ""}`}>{money(nets[i])}</td>
              </tr>,
            ];
          })}
          {transfersNet !== 0 && (
            <tr>
              <td className="px-4 py-2 font-semibold text-gray-900">Pindah dana antar akun (bersih)</td>
              <td className={`px-4 py-2 text-right font-semibold ${transfersNet < 0 ? "text-red-600" : "text-green-700"}`}>{money(transfersNet)}</td>
            </tr>
          )}
          <tr className="bg-gray-50">
            <td className="px-4 py-2 font-semibold text-gray-900">{change < 0 ? "Penurunan kas" : "Kenaikan kas"}</td>
            <td className={`px-4 py-2 text-right font-semibold ${change < 0 ? "text-red-600" : "text-green-700"}`}>{money(change)}</td>
          </tr>
          <tr className="bg-gray-50">
            <td className="px-4 py-3 font-bold text-gray-900">Saldo kas akhir periode</td>
            <td className={`px-4 py-3 text-right font-bold ${closing < 0 ? "text-red-600" : ""}`}>{money(closing)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
