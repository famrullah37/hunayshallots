import Link from "next/link";
import { isPayoutChannel } from "@/lib/payout";
import { isDepositChannel } from "@/lib/deposit";
import { getDpPercent } from "@/lib/deposit-server";
import DepositPanel from "@/components/admin/DepositPanel";
import { prisma } from "@/lib/prisma";
import { getOrders, updateOrderStatus, updateLocalOrderStatus } from "@/actions/order";
import StatusSelect from "@/components/admin/StatusSelect";
import type { OrderItemInput } from "@/actions/order";
import { fetchLocalOrders, isLocalOrdersEnabled, localAddress, type LocalOrder } from "@/lib/bawanghunay";
import { getShipments } from "@/actions/shipments";
import ShipmentBox from "@/components/admin/ShipmentBox";
import { LOCAL_STATUSES, PAYMENT_METHODS, marketplaceStatusesFor } from "@/lib/status";
import {
  getMarketplaceOrders,
  updateMarketplaceCustomer,
  updateMarketplaceOrderStatus,
  type MarketplaceItem,
} from "@/actions/marketplace";
import CustomerEdit from "@/components/admin/CustomerEdit";
import { getProducts } from "@/lib/catalog";
import StockAlert from "@/components/admin/StockAlert";
import PaidToggle from "@/components/admin/PaidToggle";
import { getPayments, setPaid } from "@/actions/payments";
import { orderNumber, paymentKey, resolveLocalProductId } from "@/lib/sales";
import type { StockChannel } from "@/lib/stock";
import { STOCK_OUT_STATUSES } from "@/lib/status";
import { requirePermission } from "@/actions/auth";
import { can } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pesanan | Hunay Admin" };

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const weight = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g} g`);
const dateTime = (d: Date) => d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });

type ExportOrder = Awaited<ReturnType<typeof getOrders>>[number];
type MarketplaceOrder = Awaited<ReturnType<typeof getMarketplaceOrders>>[number];
type ManualChannel = "tiktok" | "shopee" | "instagram" | "reseller" | "pos";
type Entry =
  | { source: "export"; date: Date; isNew: boolean; order: ExportOrder }
  | { source: "lokal"; date: Date; isNew: boolean; order: LocalOrder }
  | { source: ManualChannel; date: Date; isNew: boolean; order: MarketplaceOrder };

const SOURCE_LABEL = {
  export: { text: "🌏 hunayshallots.com", className: "bg-blue-50 text-blue-700" },
  lokal: { text: "🇮🇩 bawanghunay.com", className: "bg-red-50 text-red-700" },
  tiktok: { text: "🎵 TikTok Shop", className: "bg-gray-900 text-white" },
  shopee: { text: "🛍️ Shopee", className: "bg-orange-50 text-orange-700" },
  instagram: { text: "📸 Instagram", className: "bg-pink-50 text-pink-700" },
  reseller: { text: "🤝 Reseller / B2B", className: "bg-indigo-50 text-indigo-700" },
  pos: { text: "🏪 Penjualan Langsung", className: "bg-emerald-50 text-emerald-700" },
};

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; only?: string; info?: string }>;
}) {
  const { source = "all", only, info } = await searchParams;
  const user = await requirePermission("viewOrders");
  const canChangeStatus = can(user.role, "changeOrderStatus");
  const canMarkPaid = can(user.role, "markPaid");
  const canRecord = can(user.role, "recordManualOrders");
  const canEditCustomer = can(user.role, "editCustomer");
  // Not rendered at all (so never sent to the browser) for roles without it.
  const canSeeContact = can(user.role, "viewBuyerContact");

  const [exportOrders, localOrders, marketplaceOrders, products, payments, shipments] = await Promise.all([
    getOrders().catch(() => []),
    fetchLocalOrders(),
    getMarketplaceOrders().catch(() => []),
    getProducts().catch(() => []),
    getPayments().catch(() => new Map()),
    getShipments().catch(() => new Map()),
  ]);
  // Reseller / B2B orders: their DP / part payments, the DP rule and the accounts to pay into.
  const resellerIds = marketplaceOrders.filter((o) => isDepositChannel(o.channel)).map((o) => o.id);
  const [installments, dpPercent, payAccounts] = resellerIds.length
    ? await Promise.all([
        prisma.orderInstallment.findMany({ where: { orderRef: { in: resellerIds } }, orderBy: { paidAt: "asc" } }),
        getDpPercent(),
        canMarkPaid ? prisma.account.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }) : Promise.resolve([]),
      ])
    : [[], 50, []];

  const all: Entry[] = [
    ...exportOrders.map((order) => ({ source: "export" as const, date: order.createdAt, isNew: order.status === "new", order })),
    ...(localOrders ?? []).map((order) => ({
      source: "lokal" as const,
      date: new Date(order.createdAt),
      isNew: order.status === "baru",
      order,
    })),
    ...marketplaceOrders.map((order) => ({
      source: order.channel as ManualChannel,
      date: order.createdAt,
      isNew: order.status === "baru",
      order,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());

  const channelOf = (e: Entry): StockChannel =>
    e.source === "export" ? "hunayshallots" : e.source === "lokal" ? "bawanghunay" : e.source;
  const paymentOf = (e: Entry) => payments.get(paymentKey(channelOf(e), e.order.id));
  // Processed (or later) but not marked paid yet
  const isUnpaid = (e: Entry) => STOCK_OUT_STATUSES.has(e.order.status) && !paymentOf(e);
  // Orders not processed yet whose items are not (all) in stock: "menunggu stok / produksi".
  const stockById = new Map(products.map((p) => [p.id, p.stock]));
  const lineItems = (e: Entry): { productId: string; quantity: number }[] =>
    e.source === "export"
      ? (e.order.items as OrderItemInput[]).map((i) => ({ productId: i.id, quantity: i.quantity }))
      : e.source === "lokal"
        ? (e.order.items ?? []).map((i) => ({ productId: resolveLocalProductId(products, i), quantity: i.qty }))
        : (e.order.items as MarketplaceItem[]).map((i) => ({ productId: i.productId, quantity: i.quantity }));
  const waitingStock = (e: Entry) =>
    (e.isNew || (e.source === "lokal" && e.order.status === "dikonfirmasi")) &&
    lineItems(e).some((i) => i.productId && (stockById.get(i.productId) ?? 0) < i.quantity);

  const paidToggle = (e: Entry) => {
    const p = paymentOf(e);
    // Direct sales (POS) are handed over at the shop: no shipping label.
    const labelSrc = e.source === "pos" ? null : e.source === "export" || e.source === "lokal" ? e.source : "manual";
    return (
      <>
      {waitingStock(e) && (
        <Link
          href="/admin/production#kebutuhan"
          className="text-xs font-semibold text-amber-800 bg-amber-100 rounded-full px-2 py-1 hover:underline"
          title="Stok belum cukup: lihat Kebutuhan dari pesanan di Produksi"
        >
          ⏳ Menunggu stok
        </Link>
      )}
      {labelSrc && canChangeStatus && (
        <Link
          href={`/admin/orders/label?src=${labelSrc}&id=${encodeURIComponent(e.order.id)}`}
          className="text-xs font-semibold text-gray-600 border border-gray-300 rounded-lg px-2 py-1 hover:border-green-700 hover:text-green-700"
          title="Cetak label pengiriman"
        >
          🏷️ Label
        </Link>
      )}
      {!p && isPayoutChannel(channelOf(e)) ? (
        // TikTok Shop / Shopee: Lunas only once the payout is recorded (date, account, amount).
        <Link
          href="/admin/pencairan"
          className="text-xs font-semibold text-amber-800 bg-amber-100 rounded-full px-2 py-1 hover:underline"
          title="Dana cair 3–7 hari setelah diterima pembeli; dicatat di Keuangan → Pencairan"
        >
          {e.order.status === "selesai" ? "⏳ Menunggu cair" : "Belum lunas"}
        </Link>
      ) : (
        <PaidToggle
          paid={Boolean(p)}
          paidBy={p?.paidBy}
          paidAt={p?.paidAt}
          onChange={setPaid.bind(null, channelOf(e), e.order.id)}
          readOnly={!canMarkPaid || (isPayoutChannel(channelOf(e)) && user.role !== "admin")}
        />
      )}
      </>
    );
  };

  // No. resi box for orders that are shipped (POS sales are handed over at the shop).
  const shippingBox = (e: Entry) => {
    if (e.source === "pos") return null;
    const sh = shipments.get(paymentKey(channelOf(e), e.order.id));
    const buyer =
      e.source === "export"
        ? { name: e.order.customerName, phone: e.order.whatsapp }
        : e.source === "lokal"
          ? { name: e.order.customer?.name, phone: e.order.customer?.phone }
          : { name: e.order.customerName, phone: e.order.customerPhone };
    return (
      <ShipmentBox
        channel={channelOf(e)}
        orderRef={e.order.id}
        saved={sh ? { courier: sh.courier, trackingNo: sh.trackingNo, shippedAt: sh.shippedAt.toISOString(), shippedBy: sh.shippedBy } : null}
        defaultCourier={e.source === "lokal" ? e.order.courier : undefined}
        buyerName={buyer.name}
        buyerPhone={canSeeContact ? buyer.phone : null}
        english={e.source === "export"}
        canEdit={canChangeStatus}
      />
    );
  };

  const entries = all.filter(
    (e) =>
      (source === "all" || e.source === source) &&
      (only !== "new" || e.isNew) &&
      (only !== "unpaid" || isUnpaid(e)),
  );
  const newCount = all.filter((e) => e.isNew).length;
  const unpaidCount = all.filter(isUnpaid).length;

  const filterHref = (s: string, o?: string) => {
    const p = new URLSearchParams();
    if (s !== "all") p.set("source", s);
    if (o) p.set("only", o);
    const q = p.toString();
    return q ? `/admin/orders?${q}` : "/admin/orders";
  };
  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-sm font-semibold transition ${active ? "bg-green-700 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-green-700"}`;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h1 className="text-2xl font-bold text-gray-900">
          Pesanan ({all.length})
          {newCount > 0 && <span className="ml-2 text-base font-semibold text-red-600">· {newCount} baru</span>}
        </h1>
        {canRecord && (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/orders/new"
              className="px-4 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition"
            >
              + Catat Pesanan TikTok Shop / Shopee
            </Link>
          </div>
        )}
      </div>
      <p className="text-sm text-gray-500 mb-4">
        Pesanan dari hunayshallots.com (ekspor/retail luar negeri), bawanghunay.com (pasar Indonesia), TikTok Shop, Shopee,
        dan penjualan langsung (POS) dalam satu daftar. Stok berkurang otomatis saat pesanan diproses.
      </p>

      <StockAlert products={products} />

      {info && (
        <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          ⏳ {info.slice(0, 400)} Lihat <Link href="/admin/production#kebutuhan" className="underline">Produksi → Kebutuhan dari pesanan</Link>.
        </div>
      )}
      {isLocalOrdersEnabled && localOrders === null && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Pesanan bawanghunay.com tidak bisa dimuat saat ini. Yang tampil hanya pesanan hunayshallots.com.
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-6">
        <Link href={filterHref("all", only)} className={chip(source === "all")}>Semua</Link>
        {(
          <Link href={filterHref("export", only)} className={chip(source === "export")}>hunayshallots.com</Link>
        )}
        {isLocalOrdersEnabled && (
          <Link href={filterHref("lokal", only)} className={chip(source === "lokal")}>bawanghunay.com</Link>
        )}
        <Link href={filterHref("tiktok", only)} className={chip(source === "tiktok")}>TikTok Shop</Link>
        <Link href={filterHref("shopee", only)} className={chip(source === "shopee")}>Shopee</Link>
        <Link href={filterHref("instagram", only)} className={chip(source === "instagram")}>Instagram</Link>
        <Link href={filterHref("reseller", only)} className={chip(source === "reseller")}>Reseller</Link>
        <Link href={filterHref("pos", only)} className={chip(source === "pos")}>Penjualan Langsung</Link>
        <span className="mx-1 border-l border-gray-200" />
        <Link href={filterHref(source, only === "new" ? undefined : "new")} className={chip(only === "new")}>
          Hanya yang baru
        </Link>
        <Link href={filterHref(source, only === "unpaid" ? undefined : "unpaid")} className={chip(only === "unpaid")}>
          Belum lunas{unpaidCount > 0 && ` (${unpaidCount})`}
        </Link>
      </div>

      {entries.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          Belum ada pesanan.
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((e) =>
            e.source === "export" ? (
              <ExportOrderCard key={`export-${e.order.id}`} contact={canSeeContact} order={e.order} paid={paidToggle(e)} readOnly={!canChangeStatus} shipping={shippingBox(e)} />
            ) : e.source === "lokal" ? (
              <LocalOrderCard key={`lokal-${e.order.id}`} contact={canSeeContact} order={e.order} paid={paidToggle(e)} readOnly={!canChangeStatus} shipmentBox={shippingBox(e)} />
            ) : (
              <MarketplaceOrderCard
                key={`mp-${e.order.id}`}
                order={e.order}
                paid={paidToggle(e)}
                readOnly={!canChangeStatus}
                canEditCustomer={canEditCustomer}
                contact={canSeeContact}
                isAdmin={user.role === "admin"}
                shipping={shippingBox(e)}
                deposit={
                  isDepositChannel(e.order.channel) ? (
                    <DepositPanel
                      order={e.order}
                      paid={Boolean(paymentOf(e))}
                      installments={installments.filter((i) => i.orderRef === e.order.id)}
                      dpPercent={dpPercent}
                      accounts={payAccounts}
                      canRecord={canMarkPaid}
                      isAdmin={user.role === "admin"}
                    />
                  ) : null
                }
              />
            )
          )}
        </div>
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: keyof typeof SOURCE_LABEL }) {
  const s = SOURCE_LABEL[source];
  return <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${s.className}`}>{s.text}</span>;
}

function ExportOrderCard({
  order: o,
  paid,
  readOnly,
  shipping,
  contact,
}: {
  order: ExportOrder;
  paid: React.ReactNode;
  readOnly: boolean;
  shipping: React.ReactNode;
  contact: boolean;
}) {
  const items = o.items as OrderItemInput[];
  const waDigits = o.whatsapp.replace(/\D/g, "");
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge source="export" />
          <span className="font-mono text-xs font-semibold text-gray-600">{orderNumber(o)}</span>
          <h2 className="font-bold text-gray-900">
            {o.customerName} <span className="font-normal text-gray-500">— {o.country}</span>
          </h2>
        </div>
        <div className="flex items-center gap-3">
          {paid}
          <StatusSelect status={o.status} handledBy={o.handledBy} onChange={updateOrderStatus.bind(null, o.id)} readOnly={readOnly} />
          <span className="text-xs text-gray-400">{dateTime(o.createdAt)}</span>
        </div>
      </div>

      <table className="w-full text-sm mb-3">
        <tbody>
          {items.map((i, idx) => (
            <tr key={idx} className="border-t border-gray-100">
              <td className="py-1.5">{i.name}</td>
              <td className="py-1.5 text-gray-500 text-right whitespace-nowrap">× {i.quantity}</td>
              <td className="py-1.5 text-right whitespace-nowrap">{rupiah(i.price * i.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="grid grid-cols-1 md:grid-cols-4 gap-2 text-sm">
        <div>
          <dt className="text-gray-400">WhatsApp</dt>
          <dd>
            {!contact ? (
              "—"
            ) : waDigits ? (
              <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">
                {o.whatsapp}
              </a>
            ) : (
              o.whatsapp
            )}
          </dd>
        </div>
        <div><dt className="text-gray-400">Subtotal</dt><dd className="font-semibold">{rupiah(o.subtotal)}</dd></div>
        <div><dt className="text-gray-400">Est. ongkir</dt><dd>{o.shippingEstimate != null ? rupiah(o.shippingEstimate) : "-"}</dd></div>
        <div><dt className="text-gray-400">Berat</dt><dd>{weight(o.totalWeight)}</dd></div>
      </dl>
      {contact && (
        <p className="mt-3 text-sm text-gray-700 whitespace-pre-line"><span className="text-gray-400">Alamat: </span>{[o.address, [o.city, o.state, o.postalCode].filter(Boolean).join(", "), o.country].filter(Boolean).join(", ")}</p>
      )}
      {o.notes && <p className="mt-1 text-sm text-gray-700 whitespace-pre-line"><span className="text-gray-400">Catatan: </span>{o.notes}</p>}
      {shipping}
    </div>
  );
}

// Local numbers (08…) become 628… so the wa.me link opens the right chat.
function PhoneLink({ phone }: { phone: string }) {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "62");
  if (!digits) return <>{phone}</>;
  return (
    <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">
      {phone}
    </a>
  );
}

function MarketplaceOrderCard({
  order: o,
  paid,
  readOnly,
  canEditCustomer,
  shipping,
  deposit,
  contact,
  isAdmin,
}: {
  order: MarketplaceOrder;
  /** Only the admin changes the status of a POS sale. */
  isAdmin: boolean;
  paid: React.ReactNode;
  readOnly: boolean;
  canEditCustomer: boolean;
  shipping: React.ReactNode;
  deposit?: React.ReactNode;
  contact: boolean;
}) {
  const items = o.items as MarketplaceItem[];
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge source={o.channel as ManualChannel} />
          <h2 className="font-bold text-gray-900">
            {o.customerName ?? (o.channel === "pos" ? "Pembeli langsung" : o.channel === "instagram" ? "Pembeli Instagram" : o.channel === "reseller" ? "Reseller" : "Pembeli marketplace")}{" "}
            <span className="font-normal text-gray-500">— #{o.externalId}</span>
          </h2>
        </div>
        <div className="flex items-center gap-3">
          {paid}
          <StatusSelect
            status={o.status}
            handledBy={o.handledBy}
            options={marketplaceStatusesFor(o.channel)}
            onChange={updateMarketplaceOrderStatus.bind(null, o.id)}
            readOnly={readOnly || (o.channel === "pos" && !isAdmin)}
            askReason={o.channel === "pos" ? "batal" : undefined}
          />
          <span className="text-xs text-gray-400">{dateTime(o.createdAt)}</span>
        </div>
      </div>

      <table className="w-full text-sm mb-3">
        <tbody>
          {items.map((i, idx) => (
            <tr key={idx} className="border-t border-gray-100">
              <td className="py-1.5">{i.name}</td>
              <td className="py-1.5 text-gray-500 text-right whitespace-nowrap">× {i.quantity}</td>
              <td className="py-1.5 text-right whitespace-nowrap">{rupiah(i.price * i.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm">
        <span className="text-gray-400">Total: </span>
        <span className="font-semibold">{rupiah(o.total)}</span>
        {o.paymentMethod && (
          <span className="text-gray-500">
            {" "}· {PAYMENT_METHODS.find((m) => m.value === o.paymentMethod)?.label ?? o.paymentMethod}
          </span>
        )}
        {o.platformFee > 0 && (
          <span className="text-gray-500">
            {" "}· potongan {rupiah(o.platformFee)} · bersih{" "}
            <span className="font-semibold text-gray-700">{rupiah(o.total - o.platformFee)}</span>
          </span>
        )}
      </p>
      {contact && o.customerPhone && (
        <p className="mt-1 text-sm text-gray-700">
          <span className="text-gray-400">No. HP: </span>
          <PhoneLink phone={o.customerPhone} />
        </p>
      )}
      {canEditCustomer && (
        <div className="mt-2">
          <CustomerEdit
            name={o.customerName}
            phone={o.customerPhone}
            fee={o.channel === "pos" || o.channel === "instagram" || o.channel === "reseller" ? undefined : o.platformFee}
            action={updateMarketplaceCustomer.bind(null, o.id)}
          />
        </div>
      )}
      {contact && o.address && (
        <p className="mt-1 text-sm text-gray-700 whitespace-pre-line">
          <span className="text-gray-400">Alamat: </span>
          {o.address}
        </p>
      )}
      {o.notes && (
        <p className="mt-1 text-sm text-gray-700 whitespace-pre-line">
          <span className="text-gray-400">Catatan: </span>
          {o.notes}
        </p>
      )}
      {deposit}
      {shipping}
    </div>
  );
}

function LocalOrderCard({
  order: o,
  paid,
  readOnly,
  shipmentBox,
  contact,
}: {
  order: LocalOrder;
  paid: React.ReactNode;
  readOnly: boolean;
  shipmentBox: React.ReactNode;
  contact: boolean;
}) {
  // bawanghunay.com stores Indonesian numbers like 0812…; WhatsApp needs 62812…
  const digits = (o.customer?.phone ?? "").replace(/\D/g, "").replace(/^0/, "62");
  const shipping =
    typeof o.shippingCost === "number" ? rupiah(o.shippingCost) : o.shippingEstimate ?? "-";
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <SourceBadge source="lokal" />
          <h2 className="font-bold text-gray-900">
            {o.customer?.name ?? "-"}{" "}
            <span className="font-normal text-gray-500">
              — {o.customer?.city ?? "-"}{o.customer?.zone ? ` (${o.customer.zone})` : ""}
            </span>
          </h2>
        </div>
        <div className="flex items-center gap-3">
          {paid}
          <StatusSelect
            status={o.status}
            handledBy={o.handledBy ?? null}
            options={LOCAL_STATUSES}
            onChange={updateLocalOrderStatus.bind(null, o.id)}
            readOnly={readOnly}
          />
          <span className="text-xs text-gray-400">{dateTime(new Date(o.createdAt))}</span>
        </div>
      </div>

      <table className="w-full text-sm mb-3">
        <tbody>
          {(o.items ?? []).map((i, idx) => (
            <tr key={idx} className="border-t border-gray-100">
              <td className="py-1.5">{i.productName}</td>
              <td className="py-1.5 text-gray-500 text-right whitespace-nowrap">× {i.qty}</td>
              <td className="py-1.5 text-right whitespace-nowrap">{rupiah(i.price * i.qty)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {contact && o.customer?.address && (
        <p className="mb-2 text-sm">
          <span className="text-gray-400">Alamat: </span>
          {localAddress(o.customer)}
        </p>
      )}
      <dl className="grid grid-cols-1 md:grid-cols-4 gap-2 text-sm">
        <div>
          <dt className="text-gray-400">WhatsApp</dt>
          <dd>
            {contact && digits ? (
              <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">
                {o.customer?.phone}
              </a>
            ) : (
              "-"
            )}
          </dd>
        </div>
        <div><dt className="text-gray-400">Total bayar</dt><dd className="font-semibold">{o.total != null ? rupiah(o.total) : "-"}</dd></div>
        <div><dt className="text-gray-400">Ongkir{o.courier ? ` (${o.courier})` : ""}</dt><dd>{shipping}</dd></div>
        <div>
          <dt className="text-gray-400">Pembayaran</dt>
          <dd>
            {o.paymentMethod ?? "-"}
            {o.uniqueCode ? <span className="text-gray-500"> · kode unik {o.uniqueCode}</span> : null}
          </dd>
        </div>
      </dl>
      {shipmentBox}
      <p className="mt-3 text-xs text-gray-400">{o.id}</p>
    </div>
  );
}
