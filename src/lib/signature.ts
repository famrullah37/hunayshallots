// Signature on printed invoices and quotations: an image drawn or uploaded in Pengaturan (and
// an optional company stamp), with the signer's name and title. Kept in site_settings as data
// URLs, not on Cloudinary, so the signature has no public address; it is only sent to signed-in
// staff opening a document.

import { prisma } from "@/lib/prisma";

export const SIGNATURE_KEYS = {
  image: "signature_image",
  stamp: "signature_stamp",
  name: "signature_name",
  title: "signature_title",
} as const;

export type Signature = { image: string | null; stamp: string | null; name: string | null; title: string | null };

/** Images are PNG / JPEG / WebP data URLs, at most ~300 KB. */
export const MAX_IMAGE_CHARS = 400_000;
export const isImageDataUrl = (s: string) => s.length <= MAX_IMAGE_CHARS && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(s);

export async function getSignature(): Promise<Signature> {
  const rows = await prisma.siteSettings.findMany({ where: { key: { in: Object.values(SIGNATURE_KEYS) } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value || null;
  return {
    image: get(SIGNATURE_KEYS.image),
    stamp: get(SIGNATURE_KEYS.stamp),
    name: get(SIGNATURE_KEYS.name),
    title: get(SIGNATURE_KEYS.title),
  };
}
