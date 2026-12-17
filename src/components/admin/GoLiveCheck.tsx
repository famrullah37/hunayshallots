"use client";

import { useOptimistic, useTransition } from "react";
import { toggleGoLiveCheck } from "@/actions/golive-checklist";

/** A go-live step ticked by hand; saved at once. */
export default function GoLiveCheck({ id, label, hint, done }: { id: string; label: string; hint: string; done: boolean }) {
  const [pending, start] = useTransition();
  const [checked, setChecked] = useOptimistic(done);
  return (
    <label className="flex items-start gap-3 px-4 py-3 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setChecked(next);
            await toggleGoLiveCheck(id, next);
          });
        }}
        className="mt-1 h-4 w-4 accent-green-700"
      />
      <span>
        <span className={`block text-sm font-medium ${checked ? "text-gray-500 line-through" : "text-gray-900"}`}>{label}</span>
        <span className="block text-xs text-gray-500">{hint}</span>
      </span>
    </label>
  );
}
