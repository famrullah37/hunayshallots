"use client";

import { useTransition } from "react";

export default function PaidToggle({
  paid,
  paidBy,
  paidAt,
  onChange,
}: {
  paid: boolean;
  paidBy?: string | null;
  paidAt?: Date | null;
  onChange: (paid: boolean) => Promise<void>;
}) {
  const [pending, startTransition] = useTransition();
  const toggle = () => {
    if (paid && !confirm("Batalkan status lunas pesanan ini?")) return;
    startTransition(() => onChange(!paid));
  };

  return paid ? (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      title={[paidBy && `oleh ${paidBy}`, paidAt && new Date(paidAt).toLocaleString("id-ID")].filter(Boolean).join(" · ")}
      className="rounded-full px-3 py-1 text-xs font-semibold bg-green-600 text-white disabled:opacity-60"
    >
      ✓ Lunas
    </button>
  ) : (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      className="rounded-full px-3 py-1 text-xs font-semibold border border-gray-300 text-gray-600 hover:border-green-600 hover:text-green-700 disabled:opacity-60"
    >
      Tandai lunas
    </button>
  );
}
