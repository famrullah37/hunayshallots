import Link from "next/link";
import { requireAdmin } from "@/actions/auth";
import { getAccounts, getDefaults, removeAccountQris, saveDefaults, setAccountActive } from "@/actions/accounts";
import { ROUTES, accountIcon, parseQris } from "@/lib/accounts";
import AccountForm from "@/components/admin/AccountForm";
import QrisForm from "@/components/admin/QrisForm";
import DeleteButton from "@/components/admin/DeleteButton";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Akun Kas & Bank | Hunay Admin" };

export default async function AccountsPage() {
  await requireAdmin();
  const [accounts, defaults] = await Promise.all([getAccounts(), getDefaults()]);
  const active = accounts.filter((a) => a.isActive);

  return (
    <div>
      <Link href="/admin/cash" className="text-sm text-green-700 hover:underline">
        ← Kas & Arus Kas
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-2">Akun Kas & Bank</h1>
      <p className="text-sm text-gray-500 mb-6">
        Tempat uang disimpan: kas tunai (laci / brankas), rekening bank, e-wallet. Saldo setiap akun tampil di halaman Kas.
      </p>

      <h2 className="text-lg font-semibold text-gray-900 mb-3">Daftar akun</h2>
      {accounts.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-500 mb-6">
          Belum ada akun. Tambahkan di bawah, mis. &quot;Kas Toko&quot; (tunai) dan rekening bank usaha.
        </div>
      ) : (
        <div className="space-y-3 mb-6">
          {accounts.map((a) => {
            const qris = a.qrisPayload ? parseQris(a.qrisPayload) : null;
            return (
              <details key={a.id} className={`bg-white rounded-xl border border-gray-200 ${a.isActive ? "" : "opacity-60"}`}>
                <summary className="cursor-pointer list-none p-4 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold text-gray-900">
                      {accountIcon(a.type)} {a.name}
                    </span>
                    <span className="text-sm text-gray-500">
                      {[a.bankName, a.accountNumber, a.holderName && `a.n. ${a.holderName}`].filter(Boolean).map((t) => ` · ${t}`)}
                    </span>
                    {qris?.ok && <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700">QRIS</span>}
                    {a.showOnInvoice && a.type !== "tunai" && (
                      <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-semibold bg-green-50 text-green-700">Tampil di invoice</span>
                    )}
                    {!a.isActive && <span className="ml-2 text-xs text-gray-400">Nonaktif</span>}
                  </span>
                  <span className="text-xs text-green-700">Ubah ▾</span>
                </summary>
                <div className="border-t border-gray-100 p-4">
                  <AccountForm account={a} />
                  <form action={setAccountActive.bind(null, a.id, !a.isActive)} className="mt-3">
                    <button type="submit" className="text-xs text-gray-500 hover:underline">
                      {a.isActive ? "Nonaktifkan (tidak dipakai lagi; riwayat tetap ada)" : "Aktifkan lagi"}
                    </button>
                  </form>
                </div>
              </details>
            );
          })}
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-8">
        <h2 className="font-semibold text-gray-900 mb-3">Tambah akun</h2>
        <AccountForm />
      </div>

      <h2 className="text-lg font-semibold text-gray-900 mb-1">QRIS untuk POS</h2>
      <p className="text-sm text-gray-500 mb-3">
        QRIS dari bank / aplikasi merchant selalu terhubung ke satu rekening. Pasang di sini: di POS, QRIS ini otomatis diberi
        nominal belanja, dan uangnya tercatat masuk ke rekening tersebut (&quot;Bayar QRIS&quot; di bawah otomatis ikut diarahkan ke sana).
      </p>
      {active.filter((a) => a.qrisPayload).map((a) => {
        const q = parseQris(a.qrisPayload!);
        return (
          <div key={a.id} className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-200 bg-purple-50 px-4 py-2 text-sm">
            <span>
              <strong>{accountIcon(a.type)} {a.name}</strong>
              <span className="text-gray-600"> · {q.ok ? q.info.merchant : "QRIS tidak valid"}</span>
            </span>
            <DeleteButton
              action={removeAccountQris.bind(null, a.id)}
              confirmMessage={`Hapus QRIS dari ${a.name}? POS tidak bisa menampilkan QRIS sampai dipasang lagi.`}
              className="text-xs text-red-600 hover:underline"
            >
              Hapus QRIS
            </DeleteButton>
          </div>
        );
      })}
      {active.some((a) => a.type !== "tunai") ? (
        <div className="bg-white rounded-xl border border-gray-200 p-5 mb-8">
          <QrisForm accounts={active.filter((a) => a.type !== "tunai").map((a) => ({ id: a.id, name: `${accountIcon(a.type)} ${a.name}`, hasQris: Boolean(a.qrisPayload) }))} />
        </div>
      ) : (
        <p className="mb-8 text-sm text-gray-400">Tambahkan dulu akun rekening bank / e-wallet penerima QRIS.</p>
      )}

      <h2 className="text-lg font-semibold text-gray-900 mb-1">Uang masuk ke akun mana?</h2>
      <p className="text-sm text-gray-500 mb-3">
        Pesanan yang ditandai Lunas otomatis masuk ke akun yang dipilih di sini. Pilihan ini berlaku untuk pembayaran berikutnya;
        pembayaran lama yang sudah tercatat akunnya tidak ikut pindah.
      </p>
      {active.length === 0 ? (
        <p className="text-sm text-gray-400">Tambahkan akun dulu.</p>
      ) : (
        <ActionForm action={saveDefaults} className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
          {ROUTES.map((r) => (
            <label key={r.value} className="grid gap-1 sm:grid-cols-[16rem_1fr] sm:items-center">
              <span>
                <span className="block text-sm font-medium text-gray-800">{r.label}</span>
                <span className="block text-xs text-gray-500">{r.hint}</span>
              </span>
              <select
                name={r.value}
                defaultValue={defaults[r.value] ?? ""}
                className="w-full max-w-sm border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
              >
                <option value="">— belum dipilih —</option>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {accountIcon(a.type)} {a.name}
                    {r.value === "qris" && !a.qrisPayload ? " (belum ada QRIS)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <SubmitButton className="px-5 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-60">
            Simpan pengaturan
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
