"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * Button that asks for confirmation, then runs a server action. When the action returns a
 * message (e.g. "Tidak bisa dibatalkan: … sudah terjual"), nothing changed and it is shown.
 */
export default function DeleteButton({
  action,
  confirmMessage,
  className,
  children,
}: {
  action: () => Promise<string | void>;
  confirmMessage: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      className={`${className ?? ""} disabled:opacity-50`}
      onClick={() => {
        if (!confirm(confirmMessage)) return;
        startTransition(async () => {
          const message = await action();
          if (message) alert(message);
          router.refresh();
        });
      }}
    >
      {pending ? "…" : children}
    </button>
  );
}
