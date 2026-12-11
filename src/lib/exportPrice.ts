// hunayshallots.com sells at the export price when one is set; `price` stays the retail
// price that bawanghunay.com reads from /api/internal/products. Both are IDR.
export function withExportPrice<T extends { price: number; exportPrice: number | null }>(p: T): T {
  return p.exportPrice != null ? { ...p, price: p.exportPrice } : p;
}

/**
 * Product as shown to the public (pages, /api/products): export price applied, and internal
 * fields left out, so shared stock, the retail price behind the export price and POS settings
 * are not sent to every visitor.
 */
export function publicProduct<T extends { price: number; exportPrice: number | null; stock?: number; showInPos?: boolean; resellerPrice?: number | null }>(p: T) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { stock, showInPos, exportPrice, resellerPrice, ...rest } = withExportPrice(p);
  return rest;
}
