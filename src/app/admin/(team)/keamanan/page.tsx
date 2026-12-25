import { notFound } from "next/navigation";
import { requirePermission } from "@/actions/auth";
import TwoFactorPanel from "@/components/admin/TwoFactorPanel";
import { TWO_FACTOR_OFFERED, hasTwoFactor, recoveryCodesLeft } from "@/lib/two-factor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Keamanan Akun | Hunay Admin" };

/** Every role: turn the two-step login of one's own account on or off. */
export default async function AccountSecurityPage() {
  const user = await requirePermission("viewOrders");
  const enabled = await hasTwoFactor(user.id);
  if (!TWO_FACTOR_OFFERED && !enabled) notFound();
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-2">Keamanan Akun</h1>
      <p className="text-sm text-gray-500 mb-6">Akun: {user.name}</p>
      <TwoFactorPanel enabled={enabled} codesLeft={enabled ? await recoveryCodesLeft(user.id) : 0} />
    </div>
  );
}
