"use client";

import { useFormStatus } from "react-dom";

// Disabled while the form's server action runs: a double click would otherwise save twice.
export default function SubmitButton({ children, className }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? "Menyimpan…" : children}
    </button>
  );
}
