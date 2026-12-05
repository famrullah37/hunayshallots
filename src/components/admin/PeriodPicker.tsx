import Link from "next/link";
import { PERIODS } from "@/lib/period";

const chip = (active: boolean) =>
  `px-3 py-1.5 rounded-lg text-sm font-semibold transition ${active ? "bg-green-700 text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-green-700"}`;

/** Period chips plus a custom date range, as ?period=…&from=…&to= on `path`. */
export default function PeriodPicker({
  path,
  period,
  from,
  to,
}: {
  path: string;
  period: string;
  from: string;
  to: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-6">
      {PERIODS.map((p) => (
        <Link key={p.value} href={`${path}?period=${p.value}`} className={chip(period === p.value)}>
          {p.label}
        </Link>
      ))}
      <form action={path} className="flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="period" value="custom" />
        <input
          type="date"
          name="from"
          defaultValue={from}
          required
          className="border border-gray-300 rounded-lg px-2 py-1"
          aria-label="Dari tanggal"
        />
        <span className="text-gray-400">–</span>
        <input
          type="date"
          name="to"
          defaultValue={to}
          required
          className="border border-gray-300 rounded-lg px-2 py-1"
          aria-label="Sampai tanggal"
        />
        <button type="submit" className={chip(period === "custom")}>
          Terapkan
        </button>
      </form>
    </div>
  );
}

/** Same period as a query string, for links between the reports. */
export const periodQuery = (period: string, from: string, to: string) =>
  new URLSearchParams({ period, ...(period === "custom" ? { from, to } : {}) }).toString();
