// Encryption of sensitive fields before they go into the database (bank account numbers and
// holder names), so a leaked database copy or backup does not expose them. AES-256-GCM with a
// key that lives only in the server environment (DATA_ENCRYPTION_KEY, 32 bytes, base64 or hex),
// never in the database or in git. Server only.
//
// Stored form: "enc:v1:<iv>:<tag>:<ciphertext>" (base64). Values written before encryption was
// turned on are plain text; decryptField returns them as they are, and "Enkripsi data lama" in
// Pengaturan converts them.

import crypto from "crypto";

const PREFIX = "enc:v1:";

function key(): Buffer {
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (!raw) throw new Error("Kunci enkripsi (DATA_ENCRYPTION_KEY) belum diatur di server. Hubungi admin teknis.");
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("Kunci enkripsi (DATA_ENCRYPTION_KEY) harus 32 byte (base64 atau hex).");
  return buf;
}

export const isEncryptionReady = () => {
  try {
    key();
    return true;
  } catch {
    return false;
  }
};

export const isEncrypted = (v: string | null | undefined) => Boolean(v && v.startsWith(PREFIX));

/** Encrypt a value for storage; empty stays null. Throws when the key is missing. */
export function encryptField(value: string | null | undefined): string | null {
  if (value == null || value === "") return null;
  if (isEncrypted(value)) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}

/** Read a stored value: decrypts "enc:v1:" values, returns older plain values unchanged. */
export function decryptField(value: string | null | undefined): string | null {
  if (value == null || value === "") return null;
  if (!isEncrypted(value)) return value;
  try {
    const [iv, tag, ct] = value.slice(PREFIX.length).split(":");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64")), decipher.final()]).toString("utf8");
  } catch {
    // Wrong / missing key: show that it is protected rather than failing the whole page.
    return "(terenkripsi)";
  }
}

/** "1234567890" → "••••7890" for lists where the full number is not needed. */
export const maskAccount = (v: string | null | undefined) => (v && v.length > 4 ? `••••${v.slice(-4)}` : (v ?? null));
