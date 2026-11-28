// hunayshallots.com sells at the export price when one is set; `price` stays the retail
// price that bawanghunay.com reads from /api/internal/products. Both are IDR.
export function withExportPrice<T extends { price: number; exportPrice: number | null }>(p: T): T {
  return p.exportPrice != null ? { ...p, price: p.exportPrice } : p;
}
