"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** Renders text as a QR code image (generated in the browser). */
export default function QrImage({ text, size = 240, className }: { text: string; size?: number; className?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { width: size * 2, margin: 1, errorCorrectionLevel: "M" })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(""));
    return () => {
      alive = false;
    };
  }, [text, size]);
  if (!src) return <div style={{ width: size, height: size }} className={`bg-gray-100 rounded ${className ?? ""}`} />;
  // eslint-disable-next-line @next/next/no-img-element -- data URL, nothing for next/image to optimise
  return <img src={src} alt="Kode QR" width={size} height={size} className={className} />;
}
