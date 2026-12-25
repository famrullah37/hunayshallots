import { redirect } from "next/navigation";
import LoginForm from "@/components/admin/LoginForm";
import LoginReset from "@/components/admin/LoginReset";
import { getCurrentUser, isSecondStep } from "@/actions/auth";
import SecondStepForm from "@/components/admin/SecondStepForm";
import { homeFor } from "@/lib/roles";
import { IDLE_MINUTES, SESSION_MAX_HOURS } from "@/lib/idle";

export const metadata = { title: "Admin Login | Hunay" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ttl?: string; idle?: string }>;
}) {
  const { error, ttl, idle } = await searchParams;
  // Already signed in (back button, bookmark, a second tab): no login form under the admin menu.
  const user = await getCurrentUser();
  if (user) redirect(homeFor(user.role));
  const secondStep = await isSecondStep();

  const errorMessage =
    error === "rate"
      ? `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(Number(ttl) / 60)} menit.`
      : error === "redis"
      ? "Server tidak bisa membuat sesi login (koneksi Redis gagal). Hubungi admin teknis."
      : error === "code"
      ? "Kode salah 5 kali. Masukkan password lagi."
      : error
      ? "Password salah. Coba lagi."
      : null;

  return (
    <div className="min-h-screen bg-gray-100 flex items-center justify-center">
      <LoginReset />
      <div className="bg-white rounded-2xl shadow-lg p-8 w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-gray-900">Hunay Admin</h1>
          <p className="text-gray-500 text-sm mt-1">{secondStep ? "Login 2 langkah" : "Masukkan password untuk masuk"}</p>
        </div>
        {idle && !error && (
          <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-center text-sm text-amber-800">
            Sesi Anda berakhir: tidak ada kegiatan {IDLE_MINUTES} menit, atau sudah {SESSION_MAX_HOURS} jam sejak masuk. Silakan masuk lagi.
          </p>
        )}
        {secondStep ? <SecondStepForm error={Boolean(error)} /> : <LoginForm errorMessage={errorMessage} isRateLimited={error === "rate"} />}
      </div>
    </div>
  );
}
