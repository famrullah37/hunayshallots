import { requirePermission } from "@/actions/auth";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { LOG_MODULES } from "@/lib/activity";
import { roleLabel, isRole } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Log Aktivitas | Hunay Admin" };

const PAGE = 100;

const fmt = (d: Date) =>
  d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Audit trail: who changed what and when. Admin only (the (owner) layout checks). */
export default async function ActivityLogPage({
  searchParams,
}: {
  searchParams: Promise<{ modul?: string; orang?: string; q?: string; hal?: string }>;
}) {
  // Checked here too, not only in the (owner) layout: a page must not rely on its layout for auth.
  await requirePermission("viewLog");
  const { modul, orang, q, hal } = await searchParams;
  const page = Math.max(1, Number(hal) || 1);
  const where = {
    ...(modul ? { module: modul } : {}),
    ...(orang ? { userName: orang } : {}),
    ...(q ? { OR: [{ detail: { contains: q, mode: "insensitive" as const } }, { action: { contains: q, mode: "insensitive" as const } }] } : {}),
  };
  const [rows, total, people] = await Promise.all([
    prisma.activityLog.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.activityLog.count({ where }),
    prisma.activityLog.findMany({ distinct: ["userName"], select: { userName: true }, orderBy: { userName: "asc" } }),
  ]);
  const moduleLabel = (m: string) => LOG_MODULES.find((x) => x.value === m)?.label ?? m;
  const href = (p: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ modul, orang, q, ...p })) if (v) params.set(k, v);
    const s = params.toString();
    return `/admin/log${s ? `?${s}` : ""}`;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Log Aktivitas</h1>
      <p className="text-sm text-gray-500 mb-4">Siapa melakukan apa dan kapan: kas, stok, produksi, opname, pesanan, POS, produk, akun, tim.</p>

      <form className="flex flex-wrap items-end gap-2 mb-4" action="/admin/log">
        <label>
          <span className="block text-xs text-gray-500 mb-1">Modul</span>
          <select name="modul" defaultValue={modul ?? ""} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
            <option value="">Semua</option>
            {LOG_MODULES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Orang</span>
          <select name="orang" defaultValue={orang ?? ""} className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
            <option value="">Semua</option>
            {people.map((p) => (
              <option key={p.userName} value={p.userName}>
                {p.userName}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-xs text-gray-500 mb-1">Cari</span>
          <input name="q" defaultValue={q ?? ""} placeholder="mis. bawang merah, PO-2612" className="border border-gray-300 rounded-lg px-2 py-1.5 text-sm w-56" />
        </label>
        <button type="submit" className="px-4 py-1.5 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800">
          Tampilkan
        </button>
        {(modul || orang || q) && (
          <Link href="/admin/log" className="px-2 py-1.5 text-sm text-gray-500 hover:underline">
            Reset
          </Link>
        )}
      </form>

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500">Belum ada aktivitas.</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Waktu</th>
                <th className="px-4 py-3 font-medium">Orang</th>
                <th className="px-4 py-3 font-medium">Modul</th>
                <th className="px-4 py-3 font-medium">Aktivitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.id} className={r.action.includes("hapus") || r.action.includes("batal") || r.action === "login gagal" ? "bg-red-50/40" : ""}>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">{fmt(r.at)}</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <span className="text-gray-900">{r.userName}</span>
                    <span className="block text-xs text-gray-400">{isRole(r.role) ? roleLabel(r.role) : r.role}</span>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap text-gray-600">{moduleLabel(r.module)}</td>
                  <td className="px-4 py-2">
                    <span className="font-medium text-gray-900">{r.action}</span>
                    {r.detail && <span className="text-gray-600"> · {r.detail}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <span className="text-gray-500">
            Halaman {page} dari {pages} · {total} aktivitas
          </span>
          <span className="flex gap-2">
            {page > 1 && (
              <Link href={href({ hal: String(page - 1) })} className="px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50">
                ← Baru
              </Link>
            )}
            {page < pages && (
              <Link href={href({ hal: String(page + 1) })} className="px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50">
                Lama →
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
