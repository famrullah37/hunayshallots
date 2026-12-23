"use client";

import { useRef, useState } from "react";

const W = 480;
const H = 180;

/**
 * Draw a signature with finger / mouse, or upload a picture of it (a scan or photo on white
 * paper works best). Puts a PNG data URL in a hidden input `name`; "__clear" removes the saved
 * one, empty keeps it.
 */
export default function SignaturePad({ name, saved, label }: { name: string; saved: string | null; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [value, setValue] = useState("");
  const [dirty, setDirty] = useState(false);

  const ctx = () => {
    const c = canvas.current!.getContext("2d")!;
    c.lineWidth = 2.5;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = "#1e3a8a";
    return c;
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const commit = () => {
    setValue(canvas.current!.toDataURL("image/png"));
    setDirty(true);
  };
  const clearCanvas = () => ctx().clearRect(0, 0, W, H);

  const upload = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      clearCanvas();
      const scale = Math.min(W / img.width, H / img.height, 1);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx().drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(img.src);
      commit();
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-700">{label}</p>
      {saved && !dirty && (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={saved} alt={`${label} tersimpan`} className="h-16 rounded border border-gray-200 bg-white p-1" />
          <span className="text-xs text-gray-500">Tersimpan. Gambar baru di bawah untuk mengganti.</span>
        </div>
      )}
      <canvas
        ref={canvas}
        width={W}
        height={H}
        className="w-full max-w-md touch-none rounded-lg border border-dashed border-gray-300 bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = point(e);
          const c = ctx();
          c.beginPath();
          c.moveTo(p.x, p.y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = point(e);
          const c = ctx();
          c.lineTo(p.x, p.y);
          c.stroke();
        }}
        onPointerUp={() => {
          if (!drawing.current) return;
          drawing.current = false;
          commit();
        }}
      />
      <input type="hidden" name={name} value={value} />
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="cursor-pointer text-green-700 hover:underline">
          Upload gambar…
          <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        <button
          type="button"
          className="text-gray-500 hover:underline"
          onClick={() => {
            clearCanvas();
            setValue("");
            setDirty(false);
          }}
        >
          Ulangi
        </button>
        {saved && (
          <button
            type="button"
            className="text-red-600 hover:underline"
            onClick={() => {
              clearCanvas();
              setValue("__clear");
              setDirty(true);
            }}
          >
            Hapus yang tersimpan
          </button>
        )}
        {value === "__clear" && <span className="text-red-600">akan dihapus saat disimpan</span>}
      </div>
    </div>
  );
}
