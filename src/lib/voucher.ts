// Voucher rules shared by the POS screen (live preview) and the server (the real check).
// No imports from the database: client components use this file.

export type VoucherRule = {
  code: string;
  type: "persen" | "nominal";
  value: number;
  minPurchase: number;
  maxDiscount: number | null;
};

export const VOUCHER_TYPES = [
  { value: "persen", label: "Persen (%)" },
  { value: "nominal", label: "Potongan (Rp)" },
] as const;

/** "10%" / "10% maks Rp 20.000" / "Rp 5.000", plus the minimum purchase. */
export function voucherLabel(v: VoucherRule): string {
  const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
  const base = v.type === "persen" ? `${v.value}%${v.maxDiscount ? ` maks ${rp(v.maxDiscount)}` : ""}` : rp(v.value);
  return v.minPurchase > 0 ? `${base}, min. belanja ${rp(v.minPurchase)}` : base;
}

/** Discount in rupiah for a cart subtotal; 0 below the minimum purchase. Never more than the subtotal. */
export function voucherDiscount(v: VoucherRule, subtotal: number): number {
  if (subtotal <= 0 || subtotal < v.minPurchase) return 0;
  let d = v.type === "persen" ? Math.floor((subtotal * Math.min(Math.max(v.value, 0), 100)) / 100) : v.value;
  if (v.type === "persen" && v.maxDiscount) d = Math.min(d, v.maxDiscount);
  return Math.max(0, Math.min(d, subtotal));
}

export type PricedItem = { productId: string; name: string; quantity: number; price: number };

/**
 * Spread a discount over the items by value, so every report that sums item prices shows the
 * net sale. Unit prices stay whole rupiah; whatever rounding leaves is taken from one unit
 * (that unit becomes its own line), so the items add up to exactly subtotal − discount.
 * Each line keeps its price before the voucher as listPrice.
 */
export function spreadDiscount<T extends PricedItem>(items: T[], discount: number): (T & { listPrice?: number })[] {
  const subtotal = items.reduce((t, i) => t + i.price * i.quantity, 0);
  if (discount <= 0 || subtotal <= 0) return items;
  const target = subtotal - discount;
  const ratio = target / subtotal;
  const lines: (T & { listPrice?: number })[] = items.map((i) => ({ ...i, listPrice: i.price, price: Math.floor(i.price * ratio) }));
  let rest = target - lines.reduce((t, i) => t + i.price * i.quantity, 0); // 0 ≤ rest < number of units
  for (let n = 0; n < lines.length && rest > 0; n++) {
    const l = lines[n];
    // Add up to 1 rupiah per unit on whole lines first.
    const whole = Math.min(l.quantity, rest);
    if (whole === l.quantity) {
      l.price += 1;
      rest -= whole;
    } else if (whole > 0) {
      // Split: `whole` units get +1, the others keep the price.
      lines.splice(n + 1, 0, { ...l, quantity: l.quantity - whole });
      l.quantity = whole;
      l.price += 1;
      rest -= whole;
      n++;
    }
  }
  return lines;
}
