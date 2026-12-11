import Link from "next/link";
import { getProducts } from "@/actions/products";
import { requirePermission } from "@/actions/auth";
import { prisma } from "@/lib/prisma";
import { getAccountDefaults } from "@/lib/accounts-server";
import { parseQris } from "@/lib/accounts";
import PosScreen from "@/components/admin/PosScreen";

export const dynamic = "force-dynamic";
export const metadata = { title: "POS · Kasir | Hunay Admin" };

export default async function PosPage() {
  const user = await requirePermission("recordManualOrders");
  const [products, pastOrders, defaults] = await Promise.all([
    getProducts().catch(() => []),
    // Buyers from earlier POS / TikTok / Shopee sales (what kasir may see in Pelanggan), for suggestions.
    prisma.marketplaceOrder.findMany({
      where: { customerPhone: { not: null } },
      select: { customerName: true, customerPhone: true },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
    getAccountDefaults(),
  ]);
  // Static QRIS of the account set for QRIS payments; the POS fills in the amount.
  const qrisAccount = defaults.qris
    ? await prisma.account.findFirst({ where: { id: defaults.qris, isActive: true }, select: { name: true, qrisPayload: true } })
    : null;
  const qrisCheck = qrisAccount?.qrisPayload ? parseQris(qrisAccount.qrisPayload) : null;
  const qris = qrisCheck?.ok ? { payload: qrisAccount!.qrisPayload!, merchant: qrisCheck.info.merchant || qrisAccount!.name } : null;
  // One per phone number (0812… / +62812… are the same buyer), latest name wins.
  const customers = new Map<string, { name: string; phone: string; orders: number }>();
  for (const o of pastOrders) {
    const key = o.customerPhone!.replace(/\D/g, "").replace(/^0/, "62");
    if (!key) continue;
    const c = customers.get(key);
    if (c) c.orders++;
    else customers.set(key, { name: o.customerName ?? "", phone: o.customerPhone!, orders: 1 });
  }
  // Only products marked "Tampilkan di Kasir"; website-only products stay out. Products
  // hidden from the website can still be sold at the shop.
  const list = products
    .filter((p) => p.showInPos)
    .sort((a, b) => Number(b.isActive) - Number(a.isActive))
    .map((p) => ({ id: p.id, name: p.nameId, price: p.price, stock: p.stock, imageUrl: p.imageUrl, category: p.category }));
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 print:hidden">
        <h1 className="text-2xl font-bold text-gray-900">🏪 Kasir (POS)</h1>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/admin/orders/new" className="text-sm text-green-700 font-semibold hover:underline">
            Catat pesanan TikTok Shop / Shopee →
          </Link>
          <Link href="/admin/pos/tutup" className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-700">
            🔒 Tutup Kasir
          </Link>
        </div>
      </div>
      <PosScreen products={list} customers={[...customers.values()]} qris={qris} canEditPrice={user.role !== "kasir"} />
    </div>
  );
}
