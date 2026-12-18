"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";
import { getGoLive } from "@/lib/golive";
import { getAccountDefaults } from "@/lib/accounts-server";
import { ROUTES } from "@/lib/accounts";
import { CAPITAL } from "@/lib/cash";
import { isCashOnlyVendor } from "@/lib/vendor";
import { isEncrypted, isEncryptionReady } from "@/lib/field-crypto";
import { MANUAL_CHECKS } from "@/lib/golive-checklist";
import { PAKET_CATEGORY, isPaket } from "@/lib/paket";

const CHECKS_KEY = "golive_checks";

async function manualDone(): Promise<string[]> {
  const raw = (await prisma.siteSettings.findUnique({ where: { key: CHECKS_KEY } }))?.value;
  try {
    const list = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Everything the go-live checklist shows: read from the data wherever it can be. */
export async function getGoLiveChecklist() {
  await requireAdmin();
  const goLive = await getGoLive();
  // Saldo awal and stok awal only count when entered after the last trial reset.
  const since = goLive.resetAt ? new Date(goLive.resetAt) : null;
  const after = since ? { createdAt: { gte: since } } : {};
  const [users, accounts, defaults, vendors, products, costs, recipes, packRecipes, materials, capital, openings, done] = await Promise.all([
    prisma.adminUser.groupBy({ by: ["role"], where: { isActive: true }, _count: true }),
    prisma.account.findMany({ where: { isActive: true }, select: { id: true, name: true, type: true, accountNumber: true, holderName: true } }),
    getAccountDefaults(),
    prisma.vendor.findMany({ where: { isActive: true }, select: { name: true, bankName: true, bankAccount: true, bankHolder: true, paymentTerms: true } }),
    prisma.product.findMany({
      // Paket satuan too: never sold, but packed by PO, so they need a recipe, HPP and weight.
      where: { OR: [{ isActive: true }, { showInPos: true }, { category: PAKET_CATEGORY }] },
      select: { id: true, nameId: true, price: true, category: true, weight: true },
    }),
    prisma.productCost.findMany({ select: { productId: true } }),
    prisma.productMaterial.findMany({ select: { productId: true }, distinct: ["productId"] }),
    prisma.productComponent.findMany({ select: { productId: true }, distinct: ["productId"] }),
    prisma.material.groupBy({ by: ["kind"], where: { isActive: true }, _count: true }),
    prisma.cashEntry.groupBy({ by: ["accountId"], where: { type: "in", category: CAPITAL, ...after }, _sum: { amount: true } }),
    prisma.stockOpening.groupBy({ by: ["scope"], where: after, _count: true }),
    manualDone(),
  ]);
  const vendorRows = await prisma.vendor.findMany({ select: { bankAccount: true, bankHolder: true } });
  const plain = (v: string | null) => Boolean(v) && !isEncrypted(v);
  const unencrypted =
    vendorRows.filter((v) => plain(v.bankAccount) || plain(v.bankHolder)).length +
    accounts.filter((a) => plain(a.accountNumber) || plain(a.holderName)).length;

  const hasCost = new Set(costs.map((c) => c.productId));
  const hasRecipe = new Set([...recipes, ...packRecipes].map((r) => r.productId));
  const capitalBy = new Map(capital.map((c) => [c.accountId, c._sum.amount ?? 0]));
  return {
    goLive,
    users: Object.fromEntries(users.map((u) => [u.role, u._count])) as Record<string, number>,
    encryption: { ready: isEncryptionReady(), unencrypted },
    accounts: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, opening: capitalBy.get(a.id) ?? null })),
    missingRoutes: ROUTES.filter((r) => !defaults[r.value] || !accounts.some((a) => a.id === defaults[r.value])).map((r) => r.label),
    vendorsWithoutBank: vendors.filter((v) => !(v.bankName && v.bankAccount) && !isCashOnlyVendor(v.paymentTerms)).map((v) => v.name),
    vendorCount: vendors.length,
    products: {
      count: products.length,
      noPrice: products.filter((p) => p.price <= 0 && !isPaket(p.category)).map((p) => p.nameId),
      noCost: products.filter((p) => !hasCost.has(p.id)).map((p) => p.nameId),
      noRecipe: products.filter((p) => p.category !== "dagangan" && !hasRecipe.has(p.id)).map((p) => p.nameId),
      noWeight: products.filter((p) => p.weight <= 0).map((p) => p.nameId),
    },
    materials: Object.fromEntries(materials.map((m) => [m.kind, m._count])) as Record<string, number>,
    openings: Object.fromEntries(openings.map((o) => [o.scope, o._count])) as Record<string, number>,
    done: done.filter((id) => MANUAL_CHECKS.some((c) => c.id === id)),
  };
}

/** Tick / untick a check done by hand (training, printer, backups, …). */
export async function toggleGoLiveCheck(id: string, checked: boolean): Promise<void> {
  const user = await requireAdmin();
  const item = MANUAL_CHECKS.find((c) => c.id === id);
  if (!item) return;
  const done = new Set(await manualDone());
  if (checked) done.add(id);
  else done.delete(id);
  const value = JSON.stringify([...done]);
  await prisma.siteSettings.upsert({ where: { key: CHECKS_KEY }, update: { value }, create: { key: CHECKS_KEY, value } });
  revalidatePath("/admin/settings/golive");
  await logActivity("sistem", checked ? "centang go-live" : "batal centang go-live", item.label, null, user);
}
