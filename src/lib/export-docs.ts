// Export documents (foreign buyers): amounts in US dollar cents, English text.

export type ExportItem = {
  productId: string;
  description: string;
  hsCode: string;
  unit: string; // pcs, carton, kg
  quantity: number; // in `unit`; for stock it is pieces of productId
  unitPriceCents: number;
  cartons: number;
  netKg: number;
  grossKg: number;
};

export const INCOTERMS = ["EXW", "FCA", "FOB", "CFR", "CIF", "DAP", "DDP"] as const;

export const EXPORT_STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-gray-100 text-gray-600" },
  quoted: { label: "Penawaran terkirim", className: "bg-blue-100 text-blue-700" },
  accepted: { label: "PI terbit (produksi / DP)", className: "bg-amber-100 text-amber-800" },
  shipped: { label: "Dikirim (CI terbit)", className: "bg-green-100 text-green-700" },
  cancelled: { label: "Batal", className: "bg-gray-200 text-gray-500" },
};

export const usd = (cents: number) =>
  `USD ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function exportTotals(items: ExportItem[], extra: { freightCents: number; insuranceCents: number; discountCents: number }) {
  const subtotal = items.reduce((t, i) => t + Math.round(i.unitPriceCents * i.quantity), 0);
  return {
    subtotal,
    total: Math.max(subtotal + extra.freightCents + extra.insuranceCents - extra.discountCents, 0),
    cartons: items.reduce((t, i) => t + i.cartons, 0),
    netKg: Math.round(items.reduce((t, i) => t + i.netKg, 0) * 100) / 100,
    grossKg: Math.round(items.reduce((t, i) => t + i.grossKg, 0) * 100) / 100,
  };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ""}`;
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` and ${words(n % 100)}` : ""}`;
  for (const [size, name] of [[1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"]] as const)
    if (n >= size) return `${words(Math.floor(n / size))} ${name}${n % size ? ` ${words(n % size)}` : ""}`;
  return "";
}

/** "Say: US Dollars One Thousand Two Hundred and Fifty and 40/100 Only" (as on export invoices). */
export function usdInWords(totalCents: number): string {
  const dollars = Math.floor(Math.max(totalCents, 0) / 100);
  const c = Math.max(totalCents, 0) % 100;
  return `Say: US Dollars ${dollars ? words(dollars) : "Zero"}${c ? ` and ${String(c).padStart(2, "0")}/100` : ""} Only`;
}
