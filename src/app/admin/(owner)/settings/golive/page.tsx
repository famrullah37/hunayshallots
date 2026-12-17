import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { getGoLiveChecklist } from "@/actions/golive-checklist";
import GoLiveCheck from "@/components/admin/GoLiveCheck";
import { MANUAL_CHECKS } from "@/lib/golive-checklist";
import { formatIDR } from "@/lib/currency";
import { formatWibDate, toWibDate } from "@/lib/period";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daftar periksa go-live | Hunay Admin" };

type Step = { ok: boolean; title: string; detail?: React.ReactNode; href?: string; link?: string; optional?: boolean };

const list = (names: string[], max = 6) => (names.length > max ? `${names.slice(0, max).join(", ")} +${names.length - max} lagi` : names.join(", "));

/** Everything to have ready for the go-live day, read from the data where possible. Admin only. */
export default async function GoLiveChecklistPage() {
  await requireAdmin();
  const c = await getGoLiveChecklist();
  const { goLive } = c;
  const roles = (r: string) => c.users[r] ?? 0;
  const tunai = c.accounts.filter((a) => a.type === "tunai");
  const banks = c.accounts.filter((a) => a.type !== "tunai");
  const withoutOpening = c.accounts.filter((a) => a.opening === null);
  const stockScopes = [
    { value: "bahan_baku", label: "Bahan baku" },
    { value: "hasil_produksi", label: "Hasil produksi (curah)" },
    { value: "kemasan", label: "Kemasan" },
    { value: "produk", label: "Produk jadi" },
  ];
  // Packed products keep their stock through the reset: their Stok Awal is only needed to correct it.
  const missingOpening = stockScopes.filter((s) => s.value !== "produk" && (c.materials[s.value] ?? 0) > 0 && !c.openings[s.value]);

  const prepare: Step[] = [
    {
      ok: true,
      title: `Tanggal go-live: ${formatWibDate(goLive.date)}`,
      detail: goLive.live ? "Sudah live." : "Laporan keuangan resmi dihitung mulai tanggal ini.",
      href: "/admin/settings",
      link: "Ubah",
    },
    {
      ok: c.encryption.ready && c.encryption.unencrypted === 0,
      title: "Kunci enkripsi aktif dan semua no. rekening terenkripsi",
      detail: !c.encryption.ready
        ? "DATA_ENCRYPTION_KEY belum diatur di server."
        : c.encryption.unencrypted
          ? `${c.encryption.unencrypted} data rekening belum terenkripsi: klik "Enkripsi sekarang" di Pengaturan.`
          : "Aktif.",
      href: "/admin/settings",
      link: "Pengaturan",
    },
    {
      ok: roles("kasir") > 0 && roles("keuangan") > 0 && roles("direktur") > 0 && roles("produksi") > 0,
      title: "Akun tim dibuat (satu orang satu akun)",
      detail: `Kasir ${roles("kasir")} · Keuangan ${roles("keuangan")} · Direktur ${roles("direktur")} · Produksi ${roles("produksi")} · Gudang ${roles("gudang")} (opsional)`,
      href: "/admin/users",
      link: "Tim",
    },
    {
      ok: tunai.length > 0 && banks.length > 0 && c.missingRoutes.length === 0,
      title: "Akun kas & bank lengkap, setiap jalur pembayaran punya akun",
      detail: (
        <>
          {tunai.length} kas tunai · {banks.length} bank / e-wallet.
          {c.missingRoutes.length > 0 && <> Belum diatur: {c.missingRoutes.join(", ")}.</>}
        </>
      ),
      href: "/admin/cash/akun",
      link: "Kelola akun",
    },
    {
      ok: c.vendorsWithoutBank.length === 0,
      title: "Rekening semua vendor lengkap (atau Syarat bayar \"Tunai\")",
      detail: c.vendorsWithoutBank.length ? `Belum: ${list(c.vendorsWithoutBank)}.` : `${c.vendorCount} vendor aktif, semua siap.`,
      href: "/admin/cash/vendor",
      link: "Data vendor",
    },
    {
      ok: c.products.count > 0 && !c.products.noPrice.length && !c.products.noCost.length && !c.products.noRecipe.length,
      title: "Produk: harga jual, HPP dan resep kemas terisi",
      detail: (
        <>
          {c.products.count} produk di website / POS.
          {c.products.noPrice.length > 0 && <> Tanpa harga: {list(c.products.noPrice)}.</>}
          {c.products.noCost.length > 0 && <> Tanpa HPP: {list(c.products.noCost)}.</>}
          {c.products.noRecipe.length > 0 && <> Tanpa resep: {list(c.products.noRecipe)}.</>}
          {c.products.noWeight.length > 0 && <> Tanpa berat (ongkir): {list(c.products.noWeight)}.</>}
        </>
      ),
      href: "/admin/products",
      link: "Produk",
    },
    {
      ok: (c.materials.bahan_baku ?? 0) > 0 && (c.materials.hasil_produksi ?? 0) > 0 && (c.materials.kemasan ?? 0) > 0,
      title: "Daftar bahan dibuat (satuan sudah benar)",
      detail: `Bahan baku ${c.materials.bahan_baku ?? 0} · Hasil produksi ${c.materials.hasil_produksi ?? 0} · Kemasan ${c.materials.kemasan ?? 0}. Satuan jangan diganti setelah go-live (minyak: kg atau liter, plastik rol: meter).`,
      href: "/admin/stock",
      link: "Stok",
    },
  ];

  const day: Step[] = [
    {
      ok: Boolean(goLive.resetAt),
      title: "Reset data uji coba (sehari sebelum go-live)",
      detail: goLive.resetAt
        ? `Terakhir direset ${formatWibDate(toWibDate(new Date(goLive.resetAt)))}. Kalau masih ada transaksi uji coba sesudahnya, reset lagi.`
        : goLive.live
          ? "Tidak pernah direset."
          : "Belum. Hanya bisa sebelum tanggal go-live.",
      href: "/admin/settings",
      link: "Reset",
    },
    {
      ok: c.accounts.length > 0 && withoutOpening.length === 0,
      title: "Saldo awal setiap akun kas & bank diisi",
      detail: (
        <>
          Kas → Pemasukan, kategori &quot;Modal / saldo awal&quot;, sesuai saldo nyata (mutasi bank / uang di laci & brankas). Akun yang saldonya
          memang 0 boleh dilewati.
          {c.accounts.map((a) => (
            <span key={a.id} className="block">
              {a.opening === null ? "⬜" : "✅"} {a.name}
              {a.opening !== null && ` · ${formatIDR(a.opening)}`}
            </span>
          ))}
        </>
      ),
      href: "/admin/cash",
      link: "Kas",
    },
    {
      ok: missingOpening.length === 0,
      title: "Stok awal diisi per jenis (setelah hitung fisik)",
      detail: (
        <>
          Isi juga nilai per satuan (harga beli).
          {stockScopes.map((s) => (
            <span key={s.value} className="block">
              {c.openings[s.value] ? "✅" : "⬜"} {s.label}
              {s.value === "produk" && !c.openings[s.value] && " (opsional: stok produk tidak ikut direset)"}
            </span>
          ))}
        </>
      ),
      href: "/admin/stock/awal",
      link: "Stok Awal",
    },
  ];

  const all = [...prepare, ...day];
  const auto = all.filter((s) => s.ok).length;
  const manual = c.done.length;
  const total = all.length + MANUAL_CHECKS.length;
  const percent = Math.round(((auto + manual) / total) * 100);

  return (
    <div className="max-w-3xl">
      <Link href="/admin/settings" className="text-sm text-green-700 hover:underline">
        ← Pengaturan
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-1">Daftar periksa go-live</h1>
      <p className="text-sm text-gray-500 mb-4">
        Semua yang perlu siap sebelum pembukuan resmi mulai {formatWibDate(goLive.date)}. Centang hijau terisi otomatis dari data; bagian terakhir
        dicentang sendiri.
      </p>

      <div className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex items-baseline justify-between">
          <p className="font-semibold text-gray-900">
            {auto + manual} dari {total} siap
          </p>
          <p className={`text-2xl font-bold ${percent === 100 ? "text-green-700" : "text-amber-700"}`}>{percent}%</p>
        </div>
        <div className="mt-2 h-2 rounded-full bg-gray-100">
          <div className={`h-2 rounded-full ${percent === 100 ? "bg-green-600" : "bg-amber-500"}`} style={{ width: `${percent}%` }} />
        </div>
      </div>

      <Section title="1. Persiapan (sebelum go-live)" steps={prepare} />
      <Section title="2. Hari H (reset → saldo awal → stok awal)" steps={day} />

      <h2 className="text-lg font-semibold text-gray-900 mb-2">3. Dicentang sendiri</h2>
      <div className="mb-8 rounded-xl border border-gray-200 bg-white divide-y divide-gray-100">
        {MANUAL_CHECKS.map((m) => (
          <GoLiveCheck key={m.id} id={m.id} label={m.label} hint={m.hint} done={c.done.includes(m.id)} />
        ))}
      </div>
    </div>
  );
}

function Section({ title, steps }: { title: string; steps: Step[] }) {
  return (
    <>
      <h2 className="text-lg font-semibold text-gray-900 mb-2">{title}</h2>
      <div className="mb-6 rounded-xl border border-gray-200 bg-white divide-y divide-gray-100">
        {steps.map((s) => (
          <div key={s.title} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="flex gap-3">
              <span className="text-lg leading-6" aria-label={s.ok ? "siap" : "belum"}>
                {s.ok ? "✅" : "⬜"}
              </span>
              <div>
                <p className="text-sm font-medium text-gray-900">{s.title}</p>
                {s.detail && <div className="text-xs text-gray-500 mt-0.5">{s.detail}</div>}
              </div>
            </div>
            {s.href && (
              <Link href={s.href} className="shrink-0 text-sm text-green-700 hover:underline">
                {s.link ?? "Buka"} →
              </Link>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
