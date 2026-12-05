// Report periods in WIB (UTC+7, no DST). Dates are "yyyy-mm-dd".

export const toWibDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
export const startOf = (date: string) => new Date(`${date}T00:00:00+07:00`);
export const addDays = (date: string, n: number) => {
  const d = startOf(date);
  d.setUTCDate(d.getUTCDate() + n);
  return toWibDate(d);
};
export const isDate = (s?: string): s is string =>
  Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(startOf(s).getTime()));

export const PERIODS = [
  { value: "today", label: "Hari ini" },
  { value: "7d", label: "7 hari" },
  { value: "month", label: "Bulan ini" },
  { value: "lastmonth", label: "Bulan lalu" },
] as const;

/** Inclusive from/to dates for display, and [start, end) instants for filtering. */
export function resolvePeriod(period: string, from?: string, to?: string) {
  const today = toWibDate(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const range = (f: string, t: string) => ({ from: f, to: t, start: startOf(f), end: startOf(addDays(t, 1)) });

  if (period === "custom" && isDate(from) && isDate(to)) return from <= to ? range(from, to) : range(to, from);
  if (period === "today") return range(today, today);
  if (period === "7d") return range(addDays(today, -6), today);
  if (period === "lastmonth") {
    const lastMonthEnd = addDays(monthStart, -1);
    return range(`${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd);
  }
  return range(monthStart, today);
}

export const formatWibDate = (date: string) =>
  startOf(date).toLocaleDateString("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
