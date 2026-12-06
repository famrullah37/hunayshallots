// Accounts (kas tunai, bank, e-wallet) and QRIS helpers. Safe to import on the client.
//
// Every incoming order payment follows a "route" (how it was paid / which site); the admin
// picks which account each route lands in, stored in site_settings as account_for_<route>.

export type AccountType = "tunai" | "bank" | "ewallet";

export const ACCOUNT_TYPES: { value: AccountType; label: string; icon: string }[] = [
  { value: "tunai", label: "Kas tunai", icon: "💵" },
  { value: "bank", label: "Rekening bank", icon: "🏦" },
  { value: "ewallet", label: "E-wallet / lainnya", icon: "📱" },
];
export const isAccountType = (v: string): v is AccountType => ACCOUNT_TYPES.some((t) => t.value === v);
export const accountIcon = (type: string) => ACCOUNT_TYPES.find((t) => t.value === type)?.icon ?? "💼";

export type Route = "manual" | "tunai" | "transfer" | "qris" | "bawanghunay" | "hunayshallots" | "marketplace";

export const ROUTES: { value: Route; label: string; hint: string }[] = [
  { value: "manual", label: "Catatan kas manual", hint: "pilihan awal di form Catat Kas, dan catatan lama" },
  { value: "tunai", label: "Bayar tunai", hint: "POS dan Instagram yang dibayar tunai" },
  { value: "transfer", label: "Bayar transfer", hint: "POS dan Instagram yang dibayar transfer" },
  { value: "qris", label: "Bayar QRIS", hint: "QRIS akun ini yang tampil di POS" },
  { value: "bawanghunay", label: "bawanghunay.com", hint: "rekening yang tertera di checkout bawanghunay.com" },
  { value: "hunayshallots", label: "hunayshallots.com", hint: "pembayaran pesanan ekspor" },
  { value: "marketplace", label: "Pencairan TikTok Shop & Shopee", hint: "rekening tujuan pencairan saldo penjual" },
];

export const routeSettingKey = (r: Route) => `account_for_${r}`;

/** Route of an order payment from its channel and (for POS / Instagram) the payment method. */
export function routeFor(channel: string, method?: string | null): Route {
  if (channel === "bawanghunay") return "bawanghunay";
  if (channel === "hunayshallots") return "hunayshallots";
  if (channel === "tiktok" || channel === "shopee") return "marketplace";
  if (method === "tunai" || method === "transfer" || method === "qris") return method;
  return channel === "pos" ? "tunai" : "transfer";
}

// ---------------------------------------------------------------------------------------
// QRIS (EMVCo merchant-presented QR). A static QRIS has point-of-initiation "11" and no
// amount; the dynamic one has "12" and tag 54 = amount, with the CRC (tag 63) recomputed.

type Tag = { id: string; value: string };

function parseTlv(payload: string): Tag[] | null {
  const tags: Tag[] = [];
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !Number.isInteger(len) || i + 4 + len > payload.length) return null;
    tags.push({ id, value: payload.slice(i + 4, i + 4 + len) });
    i += 4 + len;
  }
  return tags;
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), as QRIS requires. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export type QrisInfo = { merchant: string; city: string; dynamic: boolean };

/** Checks a QRIS payload (format and CRC). Returns merchant info, or an error message. */
export function parseQris(raw: string): { ok: true; info: QrisInfo } | { ok: false; error: string } {
  const payload = raw.trim();
  if (!payload.startsWith("000201")) return { ok: false, error: "Bukan kode QRIS (harus diawali 000201)." };
  const tags = parseTlv(payload);
  if (!tags) return { ok: false, error: "Isi kode QRIS rusak / terpotong." };
  const crcTag = tags.at(-1);
  if (crcTag?.id !== "63" || crcTag.value.length !== 4) return { ok: false, error: "Kode QRIS tidak punya CRC di akhir." };
  if (crc16(payload.slice(0, -4)) !== crcTag.value.toUpperCase()) return { ok: false, error: "CRC kode QRIS tidak cocok (salah salin?)." };
  const get = (id: string) => tags.find((t) => t.id === id)?.value ?? "";
  if (!tags.some((t) => Number(t.id) >= 26 && Number(t.id) <= 51)) return { ok: false, error: "Kode QR ini tidak berisi data merchant QRIS." };
  return { ok: true, info: { merchant: get("59"), city: get("60"), dynamic: get("01") === "12" } };
}

/** Static QRIS → dynamic QRIS for `amount` rupiah. Returns null if the payload is invalid. */
export function toDynamicQris(staticPayload: string, amount: number): string | null {
  const payload = staticPayload.trim();
  if (!parseQris(payload).ok || !Number.isInteger(amount) || amount <= 0) return null;
  const tags = parseTlv(payload)!.filter((t) => t.id !== "63" && t.id !== "54");
  const out: string[] = [];
  let amountAdded = false;
  for (const t of tags) {
    // Amount goes right before the country code (58), where QRIS issuers put it.
    if (!amountAdded && Number(t.id) > 54) {
      out.push(tlv("54", String(amount)));
      amountAdded = true;
    }
    out.push(t.id === "01" ? tlv("01", "12") : tlv(t.id, t.value));
  }
  if (!amountAdded) out.push(tlv("54", String(amount)));
  const body = `${out.join("")}6304`;
  return body + crc16(body);
}
