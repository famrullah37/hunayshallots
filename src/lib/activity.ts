// Activity log (audit trail). Call logActivity() after a change succeeds; it reads the signed-in
// user itself and never throws, so a logging problem can never break the action it records.

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/actions/auth";

export type LogModule =
  | "kas"
  | "stok"
  | "produksi"
  | "opname"
  | "pesanan"
  | "pos"
  | "voucher"
  | "produk"
  | "akun"
  | "vendor"
  | "tim"
  | "sistem";

export const LOG_MODULES: { value: LogModule; label: string }[] = [
  { value: "kas", label: "Kas" },
  { value: "stok", label: "Stok" },
  { value: "produksi", label: "Produksi" },
  { value: "opname", label: "Stock opname" },
  { value: "pesanan", label: "Pesanan" },
  { value: "pos", label: "POS" },
  { value: "voucher", label: "Voucher" },
  { value: "produk", label: "Produk & HPP" },
  { value: "akun", label: "Akun kas/bank" },
  { value: "vendor", label: "Vendor" },
  { value: "tim", label: "Tim & login" },
  { value: "sistem", label: "Pengaturan" },
];

export async function logActivity(
  module: LogModule,
  action: string,
  detail: string,
  refId?: string | null,
  who?: { id: string | null; name: string; role: string } | null,
) {
  try {
    const user = who ?? (await getCurrentUser());
    await prisma.activityLog.create({
      data: {
        userId: user?.id ?? null,
        userName: user?.name ?? "—",
        role: user?.role ?? "—",
        module,
        action,
        detail: detail.slice(0, 500),
        refId: refId ?? null,
      },
    });
  } catch (err) {
    console.error("activity log failed", err);
  }
}
