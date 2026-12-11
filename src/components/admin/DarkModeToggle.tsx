"use client";

import { useEffect, useSyncExternalStore } from "react";

// Dark mode for the admin, remembered per device (e.g. on at night). The whole admin is shown
// inverted by CSS (html.admin-dark in globals.css); photos and QR codes are turned back.
const KEY = "hunay-admin-dark";
const EVENT = "hunay-admin-dark";

const subscribe = (fn: () => void) => {
  window.addEventListener("storage", fn);
  window.addEventListener(EVENT, fn);
  return () => {
    window.removeEventListener("storage", fn);
    window.removeEventListener(EVENT, fn);
  };
};
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const write = (on: boolean) => {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: only this page view */
  }
  window.dispatchEvent(new Event(EVENT));
};

/** Applied before the page paints (inline in the admin layout), so it does not flash white. */
export const DARK_MODE_SCRIPT = `try{if(localStorage.getItem("${KEY}")==="1")document.documentElement.classList.add("admin-dark")}catch(e){}`;

export default function DarkModeToggle() {
  const dark = useSyncExternalStore(subscribe, read, () => false);
  useEffect(() => {
    document.documentElement.classList.toggle("admin-dark", dark);
    // Leaving the admin (e.g. to the website) must not keep the public pages dark.
    return () => document.documentElement.classList.remove("admin-dark");
  }, [dark]);
  return (
    <button
      type="button"
      onClick={() => write(!dark)}
      className="px-2 py-1.5 rounded-lg text-sm text-green-100 hover:text-white hover:bg-white/10"
      title={dark ? "Mode terang" : "Mode gelap (tidak silau di malam hari)"}
      aria-label={dark ? "Mode terang" : "Mode gelap"}
    >
      {dark ? "☀️" : "🌙"}
    </button>
  );
}
