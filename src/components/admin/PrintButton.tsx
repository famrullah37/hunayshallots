"use client";

/** Opens the browser's print dialog (print, or "Save as PDF"). */
export default function PrintButton({ label = "Cetak / simpan PDF" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="px-4 py-2 rounded-lg bg-gray-900 text-sm font-semibold text-white hover:bg-gray-800"
    >
      {label}
    </button>
  );
}
