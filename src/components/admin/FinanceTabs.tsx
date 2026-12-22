import Link from "next/link";

// One "Keuangan" menu with tabs (same order as its dropdown) instead of separate menus. Each tab says which
// question it answers, and the selected period carries over between tabs.
const TABS = [
  {
    key: "cash",
    href: "/admin/cash",
    label: "Kas & Arus Kas",
    question: "Berapa uang yang benar-benar masuk dan keluar, dan berapa saldonya?",
  },
  { key: "receivable", href: "/admin/piutang", label: "Piutang", question: "Siapa yang belum membayar, berapa, dan sudah berapa lama?" },
  { key: "payout", href: "/admin/pencairan", label: "Pencairan", question: "Dana TikTok Shop / Shopee mana yang sudah cair, dan mana yang masih ditahan?" },
  { key: "payable", href: "/admin/hutang", label: "Hutang", question: "Berapa yang masih harus dibayar ke vendor, dan kapan jatuh temponya?" },
  { key: "requests", href: "/admin/pengajuan", label: "Pengajuan", question: "Uang apa yang diajukan Keuangan, dan sudah disetujui / ditransfer Direktur?" },
  { key: "sales", href: "/admin/reports", label: "Penjualan", question: "Apa yang terjual, dan berapa yang belum dibayar?" },
  { key: "profit", href: "/admin/finance", label: "Laba Rugi", question: "Usaha ini untung atau rugi?" },
  { key: "balance", href: "/admin/neraca", label: "Neraca", question: "Apa saja yang dimiliki usaha hari ini, dan dari mana asalnya?" },
] as const;

export type FinanceTab = (typeof TABS)[number]["key"];

export default function FinanceTabs({ active, query }: { active: FinanceTab; query: string }) {
  const current = TABS.find((t) => t.key === active)!;
  return (
    <div className="mb-4">
      <h1 className="text-2xl font-bold text-gray-900 mb-3">Keuangan</h1>
      <nav className="flex flex-wrap gap-1 border-b border-gray-200" aria-label="Laporan keuangan">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`${t.href}?${query}`}
            aria-current={t.key === active ? "page" : undefined}
            className={`-mb-px px-4 py-2 text-sm font-semibold border-b-2 transition ${
              t.key === active ? "border-green-700 text-green-800" : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <p className="mt-3 text-base font-medium text-gray-800">{current.question}</p>
    </div>
  );
}
