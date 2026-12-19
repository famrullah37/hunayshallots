import type { Product } from "@/generated/prisma/client";

// hunayshallots.com sells at the export price when one is set; `price` stays the retail
// price that bawanghunay.com reads from /api/internal/products. Both are IDR.
export function withExportPrice<T extends { price: number; exportPrice: number | null }>(p: T): T {
  return p.exportPrice != null ? { ...p, price: p.exportPrice } : p;
}

/**
 * The only product fields shown to the public (pages, /api/products). A list of what may go
 * out, not of what to leave out: a new internal column (stock, HPP, reseller price, POS or
 * recipe settings, ...) stays private until it is added here on purpose.
 */
const PUBLIC_FIELDS = [
  "id",
  "slug",
  "nameId",
  "nameEn",
  "descriptionId",
  "descriptionEn",
  "price",
  "category",
  "imageUrl",
  "weight",
  "grossWeight",
  "isActive",
  "sortOrder",
  "whatsappText",
  "keywords",
  "createdAt",
  "updatedAt",
] as const satisfies readonly (keyof Product)[];

export type PublicProduct = Pick<Product, (typeof PUBLIC_FIELDS)[number]>;

/** Product as shown to the public: export price applied, public fields only. */
export function publicProduct(p: Product): PublicProduct {
  const priced = withExportPrice(p);
  return Object.fromEntries(PUBLIC_FIELDS.map((k) => [k, priced[k]])) as PublicProduct;
}
