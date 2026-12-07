"use client";

import { useState } from "react";
import ActionForm from "@/components/admin/ActionForm";
import SubmitButton from "@/components/admin/SubmitButton";
import { deleteShipment, saveShipment } from "@/actions/shipments";
import { COURIERS, trackingUrl, waDigits } from "@/lib/shipping";

type Saved = { courier: string; trackingNo: string; shippedAt: string; shippedBy: string | null };

const input = "border border-gray-300 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500";

/**
 * No. resi on an order card: enter courier + tracking number (moves the order to Dikirim),
 * then copy it, open the tracking page, or send it to the buyer on WhatsApp.
 */
export default function ShipmentBox({
  channel,
  orderRef,
  saved,
  defaultCourier,
  buyerName,
  buyerPhone,
  english = false,
  canEdit,
}: {
  channel: string;
  orderRef: string;
  saved: Saved | null;
  defaultCourier?: string;
  buyerName?: string | null;
  buyerPhone?: string | null;
  /** hunayshallots.com buyers get the WhatsApp message in English. */
  english?: boolean;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  if (saved && !editing) {
    const url = trackingUrl(saved.courier, saved.trackingNo);
    const phone = waDigits(buyerPhone);
    const name = buyerName?.trim() || (english ? "there" : "Kak");
    const text = english
      ? `Hi ${name}, your Hunay order has been shipped.\nCourier: ${saved.courier}\nTracking number: ${saved.trackingNo}${url ? `\nTrack: ${url}` : ""}\nThank you!`
      : `Halo ${name}, pesanan Hunay Anda sudah dikirim.\nKurir: ${saved.courier}\nNo. resi: ${saved.trackingNo}${url ? `\nLacak paket: ${url}` : ""}\nTerima kasih!`;
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-purple-50 px-3 py-2 text-sm">
        <span>
          🚚 <strong>{saved.courier}</strong> · <span className="font-mono">{saved.trackingNo}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(saved.trackingNo).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="text-xs text-purple-700 hover:underline"
        >
          {copied ? "✓ disalin" : "salin"}
        </button>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-purple-700 hover:underline">
            lacak ↗
          </a>
        )}
        {phone && (
          <a
            href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-green-700 hover:underline"
          >
            kirim resi ke pembeli (WA)
          </a>
        )}
        <span className="text-xs text-gray-400">
          {new Date(saved.shippedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" })}
          {saved.shippedBy ? ` · ${saved.shippedBy}` : ""}
        </span>
        {canEdit && (
          <span className="ml-auto flex gap-3 text-xs">
            <button type="button" onClick={() => setEditing(true)} className="text-gray-500 hover:underline">
              ubah
            </button>
            <button
              type="button"
              onClick={() => confirm("Hapus no. resi ini?") && deleteShipment(channel, orderRef)}
              className="text-red-600 hover:underline"
            >
              hapus
            </button>
          </span>
        )}
      </div>
    );
  }

  if (!canEdit) return null;
  return (
    <ActionForm action={saveShipment.bind(null, channel, orderRef)} className="mt-3 rounded-lg border border-dashed border-gray-300 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-500">🚚 No. resi:</span>
        <input
          name="courier"
          list="couriers"
          required
          defaultValue={saved?.courier ?? defaultCourier ?? ""}
          placeholder="Kurir"
          className={`${input} w-36`}
          aria-label="Kurir"
        />
        <datalist id="couriers">
          {COURIERS.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <input
          name="trackingNo"
          required
          defaultValue={saved?.trackingNo ?? ""}
          placeholder="Nomor resi"
          autoComplete="off"
          className={`${input} w-48 font-mono`}
          aria-label="Nomor resi"
        />
        <SubmitButton className="px-3 py-1.5 bg-purple-700 text-white rounded-lg text-xs font-semibold hover:bg-purple-800 disabled:opacity-60">
          Simpan &amp; tandai dikirim
        </SubmitButton>
        {editing && (
          <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-500 hover:underline">
            batal
          </button>
        )}
      </div>
    </ActionForm>
  );
}
