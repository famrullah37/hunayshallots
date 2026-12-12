"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getNewPoCount } from "@/actions/production";

const PRODUCTION = "/admin/production";
const POLL_MS = 30_000;

type Permission = NotificationPermission | "unsupported";
const noSubscribe = () => () => {};
const readPermission = (): Permission => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);

// Mute for this device only (the badge on Produksi stays).
const MUTE_KEY = "hunay-po-notify-off";
const muteListeners = new Set<() => void>();
const subscribeMute = (fn: () => void) => {
  muteListeners.add(fn);
  return () => muteListeners.delete(fn);
};
const readMute = () => {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
};
const writeMute = (off: boolean) => {
  try {
    if (off) localStorage.setItem(MUTE_KEY, "1");
    else localStorage.removeItem(MUTE_KEY);
  } catch {
    // storage blocked: nothing to remember
  }
  muteListeners.forEach((fn) => fn());
};

/** Short two-tone beep (no audio file needed). Browsers only allow it after a user click on the page. */
function beep() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.15);
    });
  } catch {
    // no audio: the notification and badge are enough
  }
}

/** match: other paths that belong to this item (e.g. the Keuangan tabs). */
export type NavItem = { href: string; label: string; match?: string[] };
/** A plain link, or a group that opens as a dropdown. */
export type NavEntry = NavItem | { label: string; children: NavItem[] };

const isGroup = (e: NavEntry): e is { label: string; children: NavItem[] } => "children" in e;

/**
 * Top menu in the order the work flows (sell, produce, stock, money, settings). Groups open as a
 * dropdown; the item for the current page and its group are highlighted.
 */
export default function AdminNav({
  entries,
  recordHref,
  newPos = null,
  notifyPos = false,
}: {
  entries: NavEntry[];
  /** Shown as a highlighted button for roles that record sales. */
  recordHref?: string;
  /** POs not started yet (null = role cannot see production). */
  newPos?: number | null;
  /** Poll for new POs and notify (roles that work on POs). */
  notifyPos?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Polled count, tied to the server value it was polled after: a newer server value (after
  // navigating) wins over an older poll.
  const [polled, setPolled] = useState<{ base: number | null; n: number } | null>(null);
  const poCount = polled && polled.base === newPos ? polled.n : (newPos ?? 0);
  const lastCount = useRef(newPos ?? 0);
  const serverCount = useRef(newPos);
  useEffect(() => {
    serverCount.current = newPos;
    lastCount.current = newPos ?? 0;
  }, [newPos]);

  // Server render hides the button ("granted"); the client reads the real permission.
  const browserPermission = useSyncExternalStore(noSubscribe, readPermission, () => "granted" as Permission);
  const [asked, setAsked] = useState<Permission | null>(null);
  const permission = asked ?? browserPermission;
  const muted = useSyncExternalStore(subscribeMute, readMute, () => false);
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Check every 30 s; when the count goes up, notify (browser notification + beep).
  useEffect(() => {
    if (!notifyPos) return;
    const timer = setInterval(async () => {
      if (document.hidden && typeof Notification !== "undefined" && Notification.permission !== "granted") return;
      const n = await getNewPoCount().catch(() => null);
      if (n === null) return;
      const added = n - lastCount.current;
      lastCount.current = n;
      setPolled({ base: serverCount.current, n });
      if (added <= 0) return;
      if (mutedRef.current) return; // muted on this device: only the badge changes
      beep();
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const title = "PO Produksi baru";
      const options = { body: `${added} PO baru dari admin menunggu dikerjakan.`, icon: "/hunay_logo.png", tag: "po-baru" };
      try {
        const note = new Notification(title, options);
        note.onclick = () => {
          window.focus();
          router.push(PRODUCTION);
        };
      } catch {
        // Android Chrome only shows notifications through a service worker registration.
        navigator.serviceWorker?.getRegistration().then((reg) => reg?.showNotification(title, options)).catch(() => {});
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [notifyPos, router]);

  // "(2) Produksi | Hunay Admin" while POs are waiting.
  useEffect(() => {
    if (!notifyPos) return;
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = poCount > 0 ? `(${poCount}) ${base}` : base;
  }, [poCount, pathname, notifyPos]);

  // One dropdown at a time: a click anywhere outside an open group (another group included)
  // closes it, and Esc closes all.
  const navRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const openGroups = () => navRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? [];
    const onPointer = (e: PointerEvent) => {
      for (const d of openGroups()) if (!d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") for (const d of openGroups()) d.open = false;
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const askPermission = async () => {
    if (typeof Notification === "undefined") return;
    setAsked(await Notification.requestPermission());
    beep();
  };
  // The longest matching href wins, so /admin/stock/opname does not also light up "Stok barang".
  const all = [...entries.flatMap((e) => (isGroup(e) ? e.children : [e])), ...(recordHref ? [{ href: recordHref, label: "" }] : [])];
  const matches = (path: string) =>
    path === "/admin" ? pathname === "/admin" : pathname === path || pathname.startsWith(`${path}/`);
  const active = all
    .flatMap((n) => [n.href, ...(n.match ?? [])].filter(matches).map((path) => ({ href: n.href, path })))
    .sort((a, b) => b.path.length - a.path.length)[0]?.href;

  const linkClass = (href: string) =>
    `px-3 py-1.5 rounded-lg text-sm transition ${
      href === active ? "bg-white/15 text-white font-semibold" : "text-green-100 hover:text-white hover:bg-white/10"
    }`;

  return (
    <div ref={navRef} className="flex flex-wrap items-center gap-1">
      {entries.map((e) =>
        isGroup(e) ? (
          // Keyed by the page: a new page remounts it closed after an item is picked.
          <details
            key={`${e.label}-${pathname}`}
            className="relative"
            onToggle={(ev) => {
              // Opening this group closes every other one (also when opened by touch or keyboard).
              const opened = ev.currentTarget;
              if (!opened.open) return;
              for (const d of navRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]") ?? []) if (d !== opened) d.open = false;
            }}
          >
            <summary
              className={`list-none cursor-pointer select-none px-3 py-1.5 rounded-lg text-sm transition ${
                e.children.some((c) => c.href === active) ? "bg-white/15 text-white font-semibold" : "text-green-100 hover:text-white hover:bg-white/10"
              }`}
            >
              {e.label} ▾
            </summary>
            <div className="absolute left-0 z-20 mt-1 w-56 rounded-lg bg-white py-1 shadow-lg ring-1 ring-black/5">
              {e.children.map((n) => (
                <Link
                  key={n.href + n.label}
                  href={n.href}
                  target={n.href.startsWith("/admin") ? undefined : "_blank"}
                  className={`block px-4 py-2 text-sm ${n.href === active ? "bg-green-50 text-green-800 font-semibold" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  {n.label}
                </Link>
              ))}
            </div>
          </details>
        ) : (
          <Link key={e.href + e.label} href={e.href} className={`${linkClass(e.href)} relative`}>
            {e.label}
            {e.href === PRODUCTION && poCount > 0 && (
              <span
                className="ml-1.5 inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white"
                aria-label={`${poCount} PO baru`}
              >
                {poCount}
              </span>
            )}
          </Link>
        ),
      )}
      {notifyPos && permission !== "default" && permission !== "unsupported" && (
        <button
          type="button"
          onClick={() => writeMute(!muted)}
          className="px-2 py-1.5 rounded-lg text-sm text-green-100 hover:text-white hover:bg-white/10"
          title={muted ? "Notifikasi PO mati di perangkat ini. Klik untuk menyalakan" : "Matikan notifikasi PO di perangkat ini"}
          aria-label={muted ? "Nyalakan notifikasi PO" : "Matikan notifikasi PO"}
        >
          {muted ? "🔕" : "🔔"}
        </button>
      )}
      {notifyPos && permission === "default" && (
        <button
          type="button"
          onClick={askPermission}
          className="px-2 py-1.5 rounded-lg text-sm text-green-100 hover:text-white hover:bg-white/10"
          title="Aktifkan notifikasi PO baru di perangkat ini"
        >
          🔔 Aktifkan notifikasi
        </button>
      )}


      {recordHref && (
        <Link
          href={recordHref}
          className={`ml-1 px-3 py-1.5 rounded-lg text-sm font-semibold transition ${
            active === recordHref ? "bg-white text-green-800" : "bg-amber-400 text-green-950 hover:bg-amber-300"
          }`}
        >
          🏪 POS
        </Link>
      )}
    </div>
  );
}
