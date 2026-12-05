"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** match: other paths that belong to this item (e.g. the Keuangan tabs). */
export type NavItem = { href: string; label: string; match?: string[] };

/**
 * Top menu: the daily pages stay visible, the rest sit under "Lainnya" so the bar
 * stays short. The item for the current page is highlighted.
 */
export default function AdminNav({
  main,
  more,
  recordHref,
}: {
  main: NavItem[];
  more: NavItem[];
  /** Shown as a highlighted button for roles that record sales. */
  recordHref?: string;
}) {
  const pathname = usePathname();
  const moreRef = useRef<HTMLDetailsElement>(null);

  // The layout stays mounted between pages: close the dropdown after picking an item.
  useEffect(() => {
    if (moreRef.current) moreRef.current.open = false;
  }, [pathname]);

  // The longest matching href wins, so /admin/orders/new does not also light up "Pesanan".
  const all = [...main, ...more, ...(recordHref ? [{ href: recordHref, label: "" }] : [])];
  const matches = (path: string) =>
    path === "/admin" ? pathname === "/admin" : pathname === path || pathname.startsWith(`${path}/`);
  const active = all
    .flatMap((n) => [n.href, ...(n.match ?? [])].filter(matches).map((path) => ({ href: n.href, path })))
    .sort((a, b) => b.path.length - a.path.length)[0]?.href;
  const moreActive = more.some((n) => n.href === active);

  const linkClass = (href: string) =>
    `px-3 py-1.5 rounded-lg text-sm transition ${
      href === active ? "bg-white/15 text-white font-semibold" : "text-green-100 hover:text-white hover:bg-white/10"
    }`;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {main.map((n) => (
        <Link key={n.href + n.label} href={n.href} className={linkClass(n.href)}>
          {n.label}
        </Link>
      ))}

      {more.length > 0 && (
        <details ref={moreRef} className="relative">
          <summary
            className={`list-none cursor-pointer select-none px-3 py-1.5 rounded-lg text-sm transition ${
              moreActive ? "bg-white/15 text-white font-semibold" : "text-green-100 hover:text-white hover:bg-white/10"
            }`}
          >
            Lainnya ▾
          </summary>
          <div className="absolute left-0 z-20 mt-1 w-48 rounded-lg bg-white py-1 shadow-lg ring-1 ring-black/5">
            {more.map((n) => (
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
      )}

      {recordHref && (
        <Link
          href={recordHref}
          className={`ml-1 px-3 py-1.5 rounded-lg text-sm font-semibold transition ${
            active === recordHref ? "bg-white text-green-800" : "bg-amber-400 text-green-950 hover:bg-amber-300"
          }`}
        >
          + Catat Penjualan
        </Link>
      )}
    </div>
  );
}
