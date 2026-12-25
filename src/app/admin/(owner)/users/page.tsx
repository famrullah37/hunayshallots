import { requireAdmin } from "@/actions/auth";
import { getUsers, createUser, setUserActive, resetUserPassword } from "@/actions/users";
import { resetTwoFactor } from "@/actions/two-factor";
import DeleteButton from "@/components/admin/DeleteButton";
import { twoFactorIds } from "@/lib/two-factor";
import { ROLES, isRole, roleLabel } from "@/lib/roles";
import { CreateUserForm, ResetPasswordForm } from "@/components/admin/UserForms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Tim | Hunay Admin" };

export default async function AdminUsersPage() {
  await requireAdmin();
  const [users, twoFactor] = await Promise.all([getUsers().catch(() => []), twoFactorIds()]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Akun Tim</h1>
      <ul className="text-sm text-gray-500 mb-6 space-y-1">
        {ROLES.map((r) => (
          <li key={r.value}>
            <strong className="text-gray-700">{r.label}</strong>: {r.desc}.
          </li>
        ))}
        <li>Akun admin utama (dari pengaturan server) tidak tampil di sini.</li>
      </ul>

      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <h2 className="font-semibold text-gray-900 mb-4">Tambah akun</h2>
        <CreateUserForm action={createUser} />
      </div>

      {users.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500">
          Belum ada akun tim.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
          {users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className={`font-semibold ${u.isActive ? "text-gray-900" : "text-gray-400 line-through"}`}>
                  {u.name} <span className="font-normal text-gray-500">@{u.username}</span>
                </p>
                <p className="text-xs text-gray-500">
                  {isRole(u.role) ? roleLabel(u.role) : u.role}
                  {!u.isActive && " · nonaktif"}
                  {twoFactor.has(u.id) && " · 🔐 2 langkah"}
                </p>
              </div>
              <div className="flex items-center gap-5">
                {twoFactor.has(u.id) && (
                  <DeleteButton
                    action={resetTwoFactor.bind(null, u.id)}
                    confirmMessage={`Matikan login 2 langkah ${u.name}? Lakukan hanya bila HP dan kode cadangannya hilang, setelah memastikan langsung ke orangnya.`}
                    className="text-sm text-gray-600 hover:text-red-600"
                  >
                    Reset 2 langkah
                  </DeleteButton>
                )}
                <ResetPasswordForm action={resetUserPassword.bind(null, u.id)} />
                <form action={setUserActive.bind(null, u.id, !u.isActive)}>
                  <button
                    type="submit"
                    className={`text-sm font-medium ${u.isActive ? "text-red-600 hover:text-red-700" : "text-green-700 hover:text-green-800"}`}
                  >
                    {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
