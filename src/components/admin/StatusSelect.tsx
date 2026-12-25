"use client";

import { useState, useTransition } from "react";
import { STATUSES, type StatusOption } from "@/lib/status";

export default function StatusSelect({
  status,
  handledBy,
  onChange,
  options = STATUSES,
  readOnly = false,
  askReason,
}: {
  status: string;
  handledBy: string | null;
  /** Resolves to a message when the change is refused (e.g. not enough stock). */
  onChange: (status: string, reason?: string) => Promise<string | void>;
  options?: readonly StatusOption[];
  /** Roles that may only view orders (kasir, gudang) see a badge instead of the select. */
  readOnly?: boolean;
  /** Status that needs a reason (cancelling a POS sale): asked before it is sent. */
  askReason?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const current = options.find((s) => s.value === status) ?? options[0];

  if (readOnly) {
    return (
      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${current.className}`}>{current.label}</span>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
      <select
        value={current.value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          setError("");
          const reason = next === askReason ? window.prompt("Alasan pembatalan (tercatat di Log Aktivitas):") : undefined;
          if (reason === null) return; // cancelled: nothing changes
          startTransition(async () => {
            const refused = await onChange(next, reason);
            if (refused) setError(refused);
          });
        }}
        className={`rounded-full px-3 py-1 font-semibold border-0 cursor-pointer disabled:opacity-60 ${current.className}`}
        aria-label="Status"
      >
        {options.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      {handledBy && status !== options[0].value && <span className="text-gray-400">oleh {handledBy}</span>}
      {error && (
        <span role="alert" className="basis-full text-right font-medium text-red-600">
          ⚠ {error}
        </span>
      )}
    </div>
  );
}
