import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { resetSpecSheet, saveSpecSheet } from "@/actions/spec-sheet";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import SpecSheetView from "@/components/SpecSheetView";
import { getSpecSheet, SPEC_LIMITS } from "@/lib/spec-sheet";

export const dynamic = "force-dynamic";
export const metadata = { title: "Spec Sheet | Hunay Admin" };

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

export default async function SpecSheetSettingsPage() {
  await requireAdmin();
  const sheet = await getSpecSheet();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/settings" className="text-sm text-green-700 hover:underline">
            ← Pengaturan
          </Link>
          <h1 className="text-2xl font-bold text-gray-900">Product Specification Sheet</h1>
          <p className="text-sm text-gray-500">
            Lembar spesifikasi untuk pembeli luar negeri, tampil di{" "}
            <a href="/spec-sheet" target="_blank" className="text-green-700 underline">
              hunayshallots.com/spec-sheet
            </a>{" "}
            (tombol &quot;Download Spec Sheet&quot; di halaman Wholesale). Pembeli bisa langsung menyimpannya sebagai PDF.
            {sheet.custom ? " Sedang memakai teks yang Anda simpan." : " Sedang memakai teks bawaan."}
          </p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="bg-white rounded-xl border border-gray-200 p-6 self-start">
          <ActionForm action={saveSpecSheet} className="space-y-3">
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Judul</span>
              <input name="title" required maxLength={SPEC_LIMITS.title} defaultValue={sheet.title} className={input} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Sub judul</span>
              <input name="subtitle" maxLength={SPEC_LIMITS.subtitle} defaultValue={sheet.subtitle} className={input} />
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Isi</span>
              <textarea
                name="body"
                required
                rows={28}
                maxLength={SPEC_LIMITS.body}
                defaultValue={sheet.body}
                className={`${input} font-mono text-xs leading-relaxed`}
              />
              <span className="mt-1 block text-xs text-gray-500">
                Satu baris satu isian. <code># Judul bagian</code> = judul bagian. <code>Nama | Isi</code> = baris tabel (pakai tanda
                |). Baris lain = paragraf biasa. Tambah, hapus atau ubah urutan baris sesuai kebutuhan.
              </span>
            </label>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">Catatan kaki</span>
              <input name="footer" maxLength={SPEC_LIMITS.footer} defaultValue={sheet.footer} className={input} />
            </label>
            <SubmitButton className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
              Simpan
            </SubmitButton>
          </ActionForm>
          {sheet.custom && (
            <form action={resetSpecSheet} className="mt-4 border-t border-gray-100 pt-3">
              <button type="submit" className="text-xs text-gray-500 hover:underline">
                Kembalikan ke teks bawaan (data perusahaan, kontak dan sertifikat seperti di website)
              </button>
            </form>
          )}
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-gray-600">Pratinjau (tersimpan)</p>
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            <SpecSheetView sheet={sheet} />
          </div>
        </div>
      </div>
    </div>
  );
}
