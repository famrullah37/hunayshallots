// Amount in Indonesian words for invoices and quotations: 1250000 -> "Satu juta dua ratus lima
// puluh ribu rupiah". Whole rupiah only (IDR has no cents in use).

const DIGITS = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];

function words(n: number): string {
  if (n < 12) return DIGITS[n];
  if (n < 20) return `${DIGITS[n - 10]} belas`;
  if (n < 100) return `${DIGITS[Math.floor(n / 10)]} puluh ${words(n % 10)}`;
  if (n < 200) return `seratus ${words(n - 100)}`;
  if (n < 1000) return `${DIGITS[Math.floor(n / 100)]} ratus ${words(n % 100)}`;
  if (n < 2000) return `seribu ${words(n - 1000)}`;
  if (n < 1_000_000) return `${words(Math.floor(n / 1000))} ribu ${words(n % 1000)}`;
  if (n < 1_000_000_000) return `${words(Math.floor(n / 1_000_000))} juta ${words(n % 1_000_000)}`;
  if (n < 1_000_000_000_000) return `${words(Math.floor(n / 1_000_000_000))} miliar ${words(n % 1_000_000_000)}`;
  return `${words(Math.floor(n / 1_000_000_000_000))} triliun ${words(n % 1_000_000_000_000)}`;
}

export function terbilang(amount: number): string {
  const n = Math.round(Math.abs(amount));
  const text = n === 0 ? "nol" : words(n).replace(/\s+/g, " ").trim();
  return `${amount < 0 ? "minus " : ""}${text} rupiah`.replace(/^./, (c) => c.toUpperCase());
}
