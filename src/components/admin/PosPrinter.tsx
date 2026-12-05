"use client";

import { useCallback, useEffect, useState } from "react";
import {
  forgetPrinter,
  isBluetoothSupported,
  pickPrinter,
  printBytes,
  printerName,
  reconnectPrinter,
} from "@/lib/bluetooth-printer";
import { receiptBytes, testBytes, type PaperWidth } from "@/lib/escpos";
import type { PosReceipt } from "@/actions/marketplace";

const PAPER_KEY = "hunay.printer.paper";
const AUTO_KEY = "hunay.printer.auto";

export type Printer = ReturnType<typeof usePrinter>;

/** Bluetooth printer state for the POS screen; settings are kept per device in localStorage. */
export function usePrinter() {
  const [supported, setSupported] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [paper, setPaperState] = useState<PaperWidth>(58);
  const [auto, setAutoState] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Browser-only APIs: read after mount so server and client render the same markup.
    /* eslint-disable react-hooks/set-state-in-effect */
    setSupported(isBluetoothSupported());
    setPaperState(localStorage.getItem(PAPER_KEY) === "80" ? 80 : 58);
    setAutoState(localStorage.getItem(AUTO_KEY) === "1");
    /* eslint-enable react-hooks/set-state-in-effect */
    if (isBluetoothSupported()) reconnectPrinter().then((ok) => ok && setName(printerName()));
  }, []);

  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Closing Chrome's picker is not an error worth showing.
      if (!/cancel|chosen/i.test(msg)) setError(msg);
    } finally {
      setBusy(false);
      setName(printerName());
    }
  }, []);

  return {
    supported,
    name,
    paper,
    auto,
    busy,
    error,
    setPaper: (p: PaperWidth) => {
      setPaperState(p);
      localStorage.setItem(PAPER_KEY, String(p));
    },
    setAuto: (on: boolean) => {
      setAutoState(on);
      localStorage.setItem(AUTO_KEY, on ? "1" : "0");
    },
    connect: () => run(async () => {
      await pickPrinter();
      await printBytes(testBytes(paper));
    }),
    test: () => run(() => printBytes(testBytes(paper))),
    forget: () => {
      forgetPrinter();
      setName(null);
    },
    /** Not connected yet: the tap that started this also opens the printer picker. */
    print: (r: PosReceipt) =>
      run(async () => {
        if (!(await reconnectPrinter())) await pickPrinter();
        await printBytes(receiptBytes(r, paper));
      }),
  };
}

export function PrinterPanel({ printer: p }: { printer: Printer }) {
  const [open, setOpen] = useState(false);
  if (!p.supported) {
    return (
      <p className="text-xs text-gray-400">
        Printer Bluetooth langsung hanya bisa di Chrome Android/komputer. Di sini pakai tombol Cetak (browser).
      </p>
    );
  }
  return (
    <div className="text-xs">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 text-gray-600">
        <span className={`inline-block w-2 h-2 rounded-full ${p.name ? "bg-green-500" : "bg-gray-300"}`} />
        {p.name ? `Printer: ${p.name}` : "Printer belum terhubung"} <span className="text-green-700 font-semibold">⚙</span>
      </button>
      {open && (
        <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={p.connect} disabled={p.busy} className="px-3 py-1.5 rounded-lg bg-green-700 text-white font-semibold disabled:opacity-60">
              {p.busy ? "Menghubungkan…" : p.name ? "Ganti printer" : "Hubungkan printer"}
            </button>
            {p.name && (
              <>
                <button type="button" onClick={p.test} disabled={p.busy} className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white">
                  Tes cetak
                </button>
                <button type="button" onClick={p.forget} className="px-3 py-1.5 text-red-600">
                  Lupakan
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-gray-600">Kertas:</span>
            {([58, 80] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => p.setPaper(w)}
                className={`px-2.5 py-1 rounded-lg border ${p.paper === w ? "bg-green-700 text-white border-green-700" : "bg-white border-gray-300"}`}
              >
                {w} mm
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-gray-700">
            <input type="checkbox" checked={p.auto} onChange={(e) => p.setAuto(e.target.checked)} className="accent-green-600" />
            Cetak struk otomatis setelah Bayar
          </label>
          <p className="text-gray-400">
            Nyalakan printer &amp; Bluetooth HP, lalu Hubungkan. Jika printer tidak muncul, printer itu hanya Bluetooth klasik —
            pakai Cetak (browser) dengan aplikasi RawBT.
          </p>
          {p.error && <p className="text-red-600">{p.error}</p>}
        </div>
      )}
    </div>
  );
}
