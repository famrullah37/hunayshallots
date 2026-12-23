"use client";

import { useState } from "react";
import type { Signature } from "@/lib/signature";
import { COMPANY_NAME as COMPANY } from "@/lib/company";
import CompanyStamp from "@/components/admin/CompanyStamp";

/**
 * "Hormat kami" block of a printed document. Digital = the saved signature (and stamp) printed;
 * manual = blank space to sign by hand after printing. The switch itself is not printed.
 */
export default function SignatureBlock({ signature, stampAuto = false, heading = "Hormat kami," }: { signature: Signature; stampAuto?: boolean; heading?: string }) {
  const [mode, setMode] = useState<"digital" | "manual">(signature.image ? "digital" : "manual");
  const digital = mode === "digital" && !!signature.image;
  return (
    <div className="text-center w-56">
      <div className="print:hidden mb-2 flex justify-center gap-3 text-xs text-gray-600">
        <label className="flex items-center gap-1">
          <input type="radio" checked={mode === "digital"} disabled={!signature.image} onChange={() => setMode("digital")} />
          Tanda tangan digital
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={mode === "manual"} onChange={() => setMode("manual")} />
          Manual
        </label>
      </div>
      {!signature.image && <p className="print:hidden mb-1 text-xs text-gray-400">Belum ada tanda tangan digital (Pengaturan).</p>}
      <p>{heading}</p>
      <div className="relative flex h-20 items-end justify-center">
        {digital && signature.stamp && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signature.stamp} alt="Cap perusahaan" className="absolute left-0 top-0 h-20 opacity-80" />
        )}
        {digital && !signature.stamp && stampAuto && <CompanyStamp size={96} className="absolute -left-4 -top-3" />}
        {digital && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signature.image!} alt="Tanda tangan" className="relative max-h-20 max-w-full" />
        )}
      </div>
      <p className="border-t border-black pt-1 font-semibold">{signature.name || COMPANY}</p>
      {signature.title && <p className="text-xs">{signature.title}</p>}
      {signature.name && <p className="text-xs">{COMPANY}</p>}
    </div>
  );
}
