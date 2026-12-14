"use client";

import { useTransition } from "react";
import { logoutAction } from "@/actions/auth";

/**
 * Logs out, then loads the login page in full: a client-side redirect would keep the admin layout
 * (menu bar) on screen above the login form.
 */
export default function LogoutButton() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await logoutAction().catch(() => {});
          window.location.replace("/admin/login");
        })
      }
      className="text-green-200 hover:text-white transition disabled:opacity-60"
    >
      Keluar
    </button>
  );
}
