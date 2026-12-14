"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { idleLogoutAction, keepAlive } from "@/actions/auth";

/** Ends the session, then loads the login page in full (a client redirect would keep the menu bar). */
async function idleLogout() {
  await idleLogoutAction().catch(() => {});
  window.location.replace("/admin/login?idle=1");
}
import { IDLE_MINUTES, IDLE_WARNING_SECONDS } from "@/lib/idle";

const EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "wheel"] as const;
// Heartbeat: the server ends the session a few minutes after the last one (all tabs closed).
const PING_MS = 60_000;
// The cashier screen waits for customers: it keeps the session alive while it is open.
const ALWAYS_ON = ["/admin/pos"];

/**
 * Logs out after IDLE_MINUTES without mouse / keyboard / touch / scroll. A countdown shows a
 * minute before, with "Tetap masuk". Sends a heartbeat every minute while the tab is open: when
 * every admin tab is closed the server session ends within a few minutes, so reopening the
 * admin later asks for the password again. A long form never expires while the user types.
 */
export default function IdleGuard() {
  const pathname = usePathname();
  const lastActive = useRef(0);
  const lastPing = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const alwaysOn = ALWAYS_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  useEffect(() => {
    const now = Date.now();
    lastActive.current = now;
    lastPing.current = now; // the page view itself extended the session
    const onActivity = () => {
      lastActive.current = Date.now();
    };
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));

    const timer = setInterval(() => {
      const t = Date.now();
      if (alwaysOn) lastActive.current = t;
      const idleMs = t - lastActive.current;
      const limitMs = IDLE_MINUTES * 60_000;

      if (idleMs >= limitMs) {
        clearInterval(timer);
        void idleLogout();
        return;
      }
      const left = Math.ceil((limitMs - idleMs) / 1000);
      setSecondsLeft(left <= IDLE_WARNING_SECONDS ? left : null);

      // Heartbeat every minute while the tab is open; tells the server whether the user was active.
      if (t - lastPing.current >= PING_MS) {
        const active = lastActive.current > lastPing.current;
        lastPing.current = t;
        keepAlive(active).then((alive) => {
          if (!alive) window.location.replace("/admin/login?idle=1");
        });
      }
    }, 1000);

    return () => {
      clearInterval(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, [alwaysOn, pathname]);

  if (secondsLeft === null) return null;
  return (
    <div className="print:hidden fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-live="assertive">
      <div className="w-full max-w-sm rounded-xl bg-white p-6 text-center shadow-xl">
        <p className="text-lg font-semibold text-gray-900">Masih di sana?</p>
        <p className="mt-2 text-sm text-gray-600">
          Tidak ada kegiatan selama {IDLE_MINUTES - 1} menit. Anda akan keluar otomatis dalam{" "}
          <strong className="text-red-600">{secondsLeft} detik</strong>.
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              lastActive.current = Date.now();
              lastPing.current = Date.now();
              setSecondsLeft(null);
              void keepAlive();
            }}
            className="rounded-lg bg-green-700 px-5 py-2 text-sm font-semibold text-white hover:bg-green-800"
          >
            Tetap masuk
          </button>
          <button
            type="button"
            onClick={() => void idleLogout()}
            className="rounded-lg border border-gray-300 px-5 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Keluar
          </button>
        </div>
      </div>
    </div>
  );
}
