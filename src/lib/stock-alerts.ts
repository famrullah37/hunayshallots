// Low-stock reminders shown under the admin menu, sent to who acts on them while there is no
// warehouse keeper yet: products to pack and curah to fry -> production; raw materials,
// packaging and trading goods to buy -> finance. Admin (and the gudang role) see everything.
// Products that already have an open PO or a waiting stock request are not repeated.

import { prisma } from "@/lib/prisma";
import { LOW_STOCK } from "@/lib/stock";
import type { Role } from "@/lib/roles";
import { PAKET_CATEGORY } from "@/lib/paket";
import { getOrderDemand, type DemandRow } from "@/actions/demand";

// The order demand reads bawanghunay.com too: computed at most once a minute for all pages.
let demandCache: { at: number; rows: DemandRow[] } | null = null;
async function cachedDemand(): Promise<DemandRow[]> {
  if (demandCache && Date.now() - demandCache.at < 60_000) return demandCache.rows;
  const rows = await getOrderDemand().catch(() => [] as DemandRow[]);
  demandCache = { at: Date.now(), rows };
  return rows;
}

export type StockAlert = { key: string; text: string; href: string; tone: "red" | "amber" };

const ALL: Role[] = ["admin", "gudang"];

export async function getStockAlerts(role: Role): Promise<StockAlert[]> {
  const wantsPacking = [...ALL, "produksi"].includes(role);
  const wantsBuying = [...ALL, "keuangan", "produksi"].includes(role);
  const wantsTrade = [...ALL, "keuangan"].includes(role);
  if (!wantsPacking && !wantsBuying && !wantsTrade) return [];

  const [products, materials, openPos, waitingRequests, demand] = await Promise.all([
    prisma.product.findMany({
      where: { stock: { lte: LOW_STOCK }, OR: [{ isActive: true }, { showInPos: true }, { category: PAKET_CATEGORY }] },
      select: { id: true, nameId: true, stock: true, category: true },
    }),
    prisma.material.findMany({ where: { isActive: true, minStock: { gt: 0 } }, select: { name: true, kind: true, stock: true, minStock: true } }),
    prisma.productionOrder.findMany({ where: { status: { in: ["baru", "dikerjakan"] } }, select: { productId: true } }),
    prisma.stockRequest.findMany({ where: { status: "diajukan" }, select: { productId: true } }),
    cachedDemand(),
  ]);
  // Waiting orders: more ordered than stock + open POs -> make now; enough, but little left after.
  const short = demand.filter((d) => d.shortage > 0);
  const tight = demand.filter((d) => d.shortage === 0 && d.ordered > 0 && d.stock + d.inProduction - d.ordered <= LOW_STOCK);
  const covered = new Set([...short, ...tight].map((d) => d.productId));
  const handled = new Set([...openPos, ...waitingRequests].map((x) => x.productId));
  const low = materials.filter((m) => m.stock <= m.minStock);
  const names = (list: { name: string }[]) => list.slice(0, 3).map((x) => x.name).join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");

  const alerts: StockAlert[] = [];
  if (wantsPacking) {
    const make = short.filter((d) => !d.bought);
    if (make.length)
      alerts.push({
        key: "orders",
        text: `Pesanan perlu segera diproduksi: ${names(make.map((d) => ({ name: `${d.name} kurang ${d.shortage} pcs` })))}`,
        href: "/admin/production#kebutuhan",
        tone: "red",
      });
    const soon = tight.filter((d) => !d.bought && !handled.has(d.productId));
    if (soon.length)
      alerts.push({
        key: "soon",
        text: `Akan menipis setelah pesanan: ${names(soon.map((d) => ({ name: `${d.name} sisa ${Math.max(d.stock + d.inProduction - d.ordered, 0)}` })))}`,
        href: "/admin/production#kebutuhan",
        tone: "amber",
      });
    const toPack = products.filter((p) => p.category !== "dagangan" && !handled.has(p.id) && !covered.has(p.id));
    if (toPack.length)
      alerts.push({
        key: "pack",
        text: `${toPack.length} produk menipis, belum ada PO: ${names(toPack.map((p) => ({ name: `${p.nameId} (${Math.max(p.stock, 0)})` })))}`,
        href: role === "admin" ? "/admin/production#buat-po" : "/admin/stock/permintaan",
        tone: toPack.some((p) => p.stock <= 0) ? "red" : "amber",
      });
    const curah = low.filter((m) => m.kind === "hasil_produksi");
    if (curah.length) alerts.push({ key: "fry", text: `Curah perlu digoreng: ${names(curah)}`, href: "/admin/production#goreng", tone: "amber" });
    if (role === "admin" || role === "produksi") {
      const waiting = waitingRequests.length;
      if (waiting) alerts.push({ key: "req", text: `${waiting} permintaan stok menunggu dijadikan PO`, href: "/admin/stock/permintaan", tone: "amber" });
    }
  }
  if (wantsBuying) {
    const toBuy = low.filter((m) => m.kind === "bahan_baku" || m.kind === "kemasan");
    if (toBuy.length)
      alerts.push({ key: "buy", text: `Bahan / kemasan perlu dibeli: ${names(toBuy)}`, href: role === "produksi" ? "/admin/stock?tab=kemasan" : "/admin/cash", tone: toBuy.some((m) => m.stock <= 0) ? "red" : "amber" });
  }
  if (wantsTrade) {
    const buyForOrders = short.filter((d) => d.bought);
    if (buyForOrders.length)
      alerts.push({
        key: "tradeorders",
        text: `Barang dagangan kurang untuk pesanan: ${names(buyForOrders.map((d) => ({ name: `${d.name} kurang ${d.shortage}` })))}`,
        href: "/admin/cash",
        tone: "red",
      });
    const trade = products.filter((p) => p.category === "dagangan" && !covered.has(p.id));
    if (trade.length) alerts.push({ key: "trade", text: `Barang dagangan menipis: ${names(trade.map((p) => ({ name: `${p.nameId} (${Math.max(p.stock, 0)})` })))}`, href: "/admin/cash", tone: "amber" });
  }
  return alerts;
}
