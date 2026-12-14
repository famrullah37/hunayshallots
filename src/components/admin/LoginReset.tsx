"use client";

import { useEffect } from "react";

/**
 * The login page sits inside the admin layout. When it is reached by a client-side redirect (session
 * ended while moving between pages) the old menu bar would stay above the form: reload in full.
 */
export default function LoginReset() {
  useEffect(() => {
    if (document.querySelector("[data-admin-nav]")) window.location.reload();
  }, []);
  return null;
}
