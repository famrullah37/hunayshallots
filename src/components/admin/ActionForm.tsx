"use client";

import { useActionState } from "react";

type Result = { ok: boolean; message: string } | null;
type State = (NonNullable<Result> & { saved: number }) | null;

/**
 * Form for a server action that returns { ok, message }: shows the message above the
 * fields and clears them after each successful save (keyed by the save count).
 */
export default function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: Result, formData: FormData) => Promise<Result>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState<State, FormData>(async (prev, formData) => {
    const result = await action(prev, formData);
    if (!result) return prev;
    return { ...result, saved: (prev?.saved ?? 0) + (result.ok ? 1 : 0) };
  }, null);

  return (
    <div>
      {state && (
        <p
          role="status"
          className={`mb-3 rounded-lg px-4 py-3 text-sm font-medium ${
            state.ok ? "bg-green-50 text-green-800 border border-green-200" : "bg-red-50 text-red-700 border border-red-200"
          }`}
        >
          {state.ok ? "✓ " : "⚠ "}
          {state.message}
        </p>
      )}
      <form key={state?.saved ?? 0} action={formAction} className={className}>
        {children}
      </form>
    </div>
  );
}
