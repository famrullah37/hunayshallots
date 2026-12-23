import { requirePermission } from "@/actions/auth";
import { reportStart } from "@/lib/golive";
import Link from "next/link";
import FinanceTabs from "@/components/admin/FinanceTabs";
import { getCashRows, getTransfers } from "@/actions/cash";
import { getAccounts } from "@/actions/accounts";
import { getSalesBetween } from "@/actions/sales";
import { getProductCosts } from "@/actions/costs";
import { getFifoBatches, getFryingBatches } from "@/actions/materials";
import { getPayableTotals } from "@/actions/payables";
import { CAPITAL, DRAWINGS, EQUIPMENT, LOAN_IN, LOAN_OUT } from "@/lib/cash";
import { accountIcon } from "@/lib/accounts";
import { formatIDR as rupiah } from "@/lib/currency";
import { formatQty, kindLabel } from "@/lib/materials";
import { addDays, formatWibDate, startOf, toWibDate } from "@/lib/period";
import { prisma } from "@/lib/prisma";
import { installmentTotals } from "@/lib/deposit-server";
import { paymentKey } from "@/lib/sales";

export const dynamic = "force-dynamic";
export const metadata = { title: "Neraca · Keuangan | Hunay Admin" };

type Item = { label: string; value: number; sub?: string };

/**
 * Balance sheet as of today. Stock is only known as it is now, so the whole sheet is "today".
 * Assets: cash & bank, receivables (sold, not paid), stock (FIFO purchase prices / HPP) and
 * equipment at cost. Liabilities: loans. Equity: capital minus drawings, and retained earnings
 * as the balancing figure (the cash book is not full double-entry bookkeeping).
 */
export default async function BalanceSheetPage() {
  // Checked here too, not only in the (owner) layout: a page must not rely on its layout for auth.
  await requirePermission("viewFinance");
  const today = toWibDate(new Date());
  const end = startOf(addDays(today, 1));
  const from = await reportStart();
  const since = from ? { gte: from } : {};

  const [{ rows, localOk }, transfers, accounts, { sales }, costs, products, materials, priced, frying, sums, openings, payables] = await Promise.all([
    getCashRows(end),
    getTransfers(end),
    getAccounts(),
    getSalesBetween(new Date(0), end),
    getProductCosts(),
    prisma.product.findMany({ where: { stock: { gt: 0 } }, select: { id: true, nameId: true, stock: true } }),
    prisma.material.findMany({ where: { stock: { gt: 0 } }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    prisma.cashEntry.findMany({
      where: { materialId: { not: null }, unitPrice: { not: null } },
      select: { materialId: true, unitPrice: true },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    getFryingBatches(50),
    prisma.cashEntry.groupBy({ by: ["category", "type"], where: { date: { lt: end, ...since } }, _sum: { amount: true } }),
    prisma.stockOpening.aggregate({ where: { date: since }, _sum: { totalValue: true } }),
    getPayableTotals(),
  ]);

  // --- Cash & bank: every cash row plus transfers between accounts.
  const balances = new Map<string | null, number>();
  const add = (id: string | null, v: number) => balances.set(id, (balances.get(id) ?? 0) + v);
  for (const r of rows) add(r.accountId, r.type === "in" ? r.amount : -r.amount);
  for (const t of transfers) {
    add(t.fromId, -t.amount);
    add(t.toId, t.amount);
  }
  const cashItems: Item[] = accounts
    .filter((a) => balances.get(a.id))
    .map((a) => ({ label: `${accountIcon(a.type)} ${a.name}`, value: balances.get(a.id)! }));
  if (balances.get(null)) cashItems.push({ label: accounts.length ? "Belum ada akun" : "Kas (belum dipisah per akun)", value: balances.get(null)! });
  const cash = sum(cashItems);

  // --- Receivables: sold and not marked Lunas. What will come in: items + shipping − marketplace fee.
  const unpaid = sales.filter((s) => !s.paid);
  // DP / part payments of unpaid orders are already cash: only the rest is still owed.
  const partPaid = await installmentTotals(unpaid.map((s) => s.orderRef));
  const receivables = unpaid.reduce((s, x) => s + Math.max(x.value + x.extra - x.fee - (partPaid.get(paymentKey(x.channel, x.orderRef)) ?? 0), 0), 0);

  // --- Stock. Materials: what is left of each FIFO batch at its purchase price; batches without a
  // price (hand stock-in) use the material's latest purchase price; curah uses the cost of its
  // latest frying batch. Finished products: stock × HPP.
  const lastPrice = new Map<string, number>();
  for (const p of priced) if (!lastPrice.has(p.materialId!)) lastPrice.set(p.materialId!, p.unitPrice!);
  // Curah per grade: cost of the batch's raw materials spread over all grades by weight.
  for (const b of frying) {
    const totalOut = b.outputs.reduce((t, o) => t + o.quantity, 0);
    if (totalOut <= 0) continue;
    const inputCosts = b.inputs.map((i) => (lastPrice.has(i.materialId) ? -i.quantity * lastPrice.get(i.materialId)! : null));
    if (!inputCosts.length || inputCosts.some((c) => c === null)) continue;
    const perUnit = inputCosts.reduce<number>((t, c) => t + (c ?? 0), 0) / totalOut;
    for (const o of b.outputs) if (!lastPrice.has(o.materialId)) lastPrice.set(o.materialId, perUnit);
  }

  const batches = await getFifoBatches(materials);
  const unvalued: string[] = [];
  const stockItems: Item[] = [];
  for (const m of materials) {
    let value = 0;
    let missing = 0;
    for (const b of batches.get(m.id) ?? []) {
      const price = b.unitPrice ?? lastPrice.get(m.id);
      if (price === undefined) missing += b.remaining;
      else value += b.remaining * price;
    }
    if (missing > 0) unvalued.push(`${m.name} ${formatQty(missing)} ${m.unit}`);
    if (value > 0) stockItems.push({ label: m.name, sub: `${kindLabel(m.kind)} · ${formatQty(m.stock)} ${m.unit}`, value: Math.round(value) });
  }
  for (const p of products) {
    const hpp = costs.get(p.id);
    if (hpp === undefined) unvalued.push(`${p.nameId} ${p.stock} pcs (HPP belum diisi)`);
    else stockItems.push({ label: p.nameId, sub: `Produk jadi · ${p.stock} pcs × ${rupiah(hpp)}`, value: hpp * p.stock });
  }
  const stock = sum(stockItems);

  // --- Equipment, loans and capital from the cash book (all time).
  const total = (category: string, type: string) =>
    sums.filter((r) => r.category === category && r.type === type).reduce((s, r) => s + (r._sum.amount ?? 0), 0);
  const equipment = total(EQUIPMENT, "out");
  const loans = Math.max(total(LOAN_IN, "in") - total(LOAN_OUT, "out"), 0);
  const capital = total(CAPITAL, "in");
  // Stock that was there before the app (Stok Awal) is capital brought in as goods.
  const openingStock = openings._sum.totalValue ?? 0;
  const drawings = total(DRAWINGS, "out");

  const assets = cash + receivables + stock + equipment;
  // Tempo purchases not paid yet: the goods are in stock, the money is still owed.
  const vendorDebt = payables.total;
  const retained = assets - loans - vendorDebt - (capital + openingStock - drawings);

  return (
    <div>
      <FinanceTabs active="balance" query="" />
      <p className="text-sm text-gray-500 mb-2">Posisi per {formatWibDate(today)}</p>
      <details className="mb-4 text-sm text-gray-500">
        <summary className="cursor-pointer text-green-700">Bagaimana neraca dihitung?</summary>
        <ul className="mt-2 list-disc pl-5 space-y-1">
          <li>Kas & bank = saldo semua akun hari ini (sama dengan halaman Kas).</li>
          <li>Piutang = pesanan terjual yang belum ditandai Lunas (harga + ongkir − potongan marketplace).</li>
          <li>
            Persediaan = sisa stok bahan baku & kemasan × harga beli per batch (FIFO), bawang goreng curah × biaya batch goreng
            terakhir, produk jadi × HPP.
          </li>
          <li>Peralatan = total pembelian &quot;{EQUIPMENT}&quot; (harga beli, belum disusutkan).</li>
          <li>Hutang vendor = pembelian tempo yang belum dibayar (halaman Hutang).</li>
          <li>Utang pinjaman = &quot;{LOAN_IN}&quot; − &quot;{LOAN_OUT}&quot; (cicilan yang termasuk bunga membuat angka ini sedikit lebih kecil).</li>
          <li>Modal = &quot;{CAPITAL}&quot; + nilai Stok Awal − prive. Laba ditahan = sisanya, supaya aset = kewajiban + modal.</li>
        </ul>
      </details>

      {!localOk && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat, jadi kas dan piutangnya belum lengkap.
        </div>
      )}
      {unvalued.length > 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Belum dinilai (tidak ada harga beli / HPP), jadi persediaan terlihat lebih kecil: {unvalued.join(", ")}.{" "}
          <Link href="/admin/products" className="underline">
            Isi HPP
          </Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 mb-6">
        <Side title="Aset (yang dimiliki)" total={assets} totalLabel="Total aset">
          <Group label="Kas & bank" value={cash} items={cashItems} />
          <Group label={`Piutang (${unpaid.length} pesanan belum lunas)`} value={receivables} href="/admin/orders" />
          <Group label="Persediaan" value={stock} items={stockItems} />
          <Group label="Peralatan & mesin" value={equipment} />
        </Side>
        <Side title="Kewajiban & modal (asal dananya)" total={loans + vendorDebt + capital + openingStock - drawings + retained} totalLabel="Total kewajiban & modal">
          <Group label="Hutang vendor (tempo)" value={vendorDebt} href="/admin/hutang" />
          <Group label="Utang pinjaman" value={loans} />
          <Group label="Modal disetor" value={capital} />
          {openingStock > 0 && <Group label="Modal awal (persediaan)" value={openingStock} href="/admin/stock/awal" hint="nilai stok awal saat mulai memakai aplikasi" />}
          <Group label="Prive (diambil pemilik)" value={-drawings} />
          <Group label={retained < 0 ? "Rugi ditahan" : "Laba ditahan"} value={retained} hint="laba yang terkumpul sejak mulai mencatat" />
        </Side>
      </div>

      {capital === 0 && (
        <p className="text-sm text-gray-500">
          Tip: catat saldo kas saat mulai memakai aplikasi sebagai &quot;{CAPITAL}&quot; di{" "}
          <Link href="/admin/cash" className="text-green-700 underline">
            Kas
          </Link>
          , supaya modal dan laba ditahan terpisah dengan benar.
        </p>
      )}
    </div>
  );
}

const sum = (items: Item[]) => items.reduce((s, i) => s + i.value, 0);
const money = (v: number) => (v < 0 ? `(${rupiah(-v)})` : rupiah(v));

function Side({ title, total, totalLabel, children }: { title: string; total: number; totalLabel: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col">
      <h2 className="px-4 py-3 bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h2>
      <div className="divide-y divide-gray-100 flex-1">{children}</div>
      <div className="flex justify-between px-4 py-3 bg-gray-50 font-bold text-gray-900">
        <span>{totalLabel}</span>
        <span className={total < 0 ? "text-red-600" : ""}>{money(total)}</span>
      </div>
    </div>
  );
}

function Group({ label, value, items, href, hint }: { label: string; value: number; items?: Item[]; href?: string; hint?: string }) {
  const head = (
    <span className="flex justify-between gap-3">
      <span className="text-gray-900">
        {href ? (
          <Link href={href} className="hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
        {hint && <span className="block text-xs text-gray-400">{hint}</span>}
      </span>
      <span className={`font-semibold whitespace-nowrap ${value < 0 ? "text-red-600" : "text-gray-900"}`}>{money(value)}</span>
    </span>
  );
  if (!items || items.length === 0) return <div className="px-4 py-3 text-sm">{head}</div>;
  return (
    <details className="px-4 py-3 text-sm">
      <summary className="cursor-pointer list-none">
        {head}
        <span className="text-xs text-green-700">rincian ▾</span>
      </summary>
      <ul className="mt-2 space-y-1">
        {items.map((i) => (
          <li key={i.label} className="flex justify-between gap-3 pl-3 text-gray-600">
            <span>
              {i.label}
              {i.sub && <span className="block text-xs text-gray-400">{i.sub}</span>}
            </span>
            <span className="whitespace-nowrap">{money(i.value)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
