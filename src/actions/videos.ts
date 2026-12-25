"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { v2 as cloudinary } from "cloudinary";
import { DEFAULT_VIDEOS } from "@/lib/video-defaults";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/** Slot 1..7 only (any other number would make a stray row or crash on the defaults). */
function checkSlot(slot: unknown): number {
  const n = Number(slot);
  if (!Number.isInteger(n) || n < 1 || n > DEFAULT_VIDEOS.length) throw new Error("Slot video tidak dikenal.");
  return n;
}

/** Only a video in this site's own Cloudinary account (what the upload returns), or none. */
function checkVideoUrl(url: unknown): string | null {
  if (url == null || url === "") return null;
  const cloud = process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const s = String(url).trim();
  if (s.length > 500 || !cloud || !s.startsWith(`https://res.cloudinary.com/${cloud}/video/upload/`)) throw new Error("Alamat video tidak valid.");
  return s;
}

const title = (v: unknown, fallback: string) => String(v ?? "").trim().slice(0, 120) || fallback;

export async function updateGalleryVideo(rawSlot: number, rawUrl: string | null) {
  const user = await requireAdmin();
  const slot = checkSlot(rawSlot);
  const videoUrl = checkVideoUrl(rawUrl);
  const def = DEFAULT_VIDEOS[slot - 1];
  await prisma.galleryVideo.upsert({
    where: { slot },
    update: { videoUrl },
    create: {
      slot,
      titleId: def.titleId,
      titleEn: def.titleEn,
      videoUrl,
    },
  });
  await logActivity("sistem", videoUrl ? "ganti video" : "hapus video", `Galeri slot ${slot}`, null, user);
  revalidatePath("/");
  revalidatePath("/admin/videos");
}

export async function updateGalleryVideoTitle(rawSlot: number, rawId: string, rawEn: string) {
  const user = await requireAdmin();
  const slot = checkSlot(rawSlot);
  const def = DEFAULT_VIDEOS[slot - 1];
  const titleId = title(rawId, def.titleId);
  const titleEn = title(rawEn, def.titleEn);
  await prisma.galleryVideo.upsert({
    where: { slot },
    update: { titleId, titleEn },
    create: {
      slot,
      titleId,
      titleEn,
      videoUrl: def.videoUrl,
    },
  });
  await logActivity("sistem", "ubah judul video", `Galeri slot ${slot}: ${titleEn}`, null, user);
  revalidatePath("/");
  revalidatePath("/admin/videos");
}

export async function getVideoUploadSignature(rawSlot: number) {
  await requireAdmin();
  const slot = checkSlot(rawSlot);
  if (!process.env.CLOUDINARY_API_SECRET) throw new Error("Cloudinary belum dikonfigurasi.");
  const timestamp = Math.round(Date.now() / 1000);
  const publicId = `hunay/videos/slot-${slot}`;
  const paramsToSign = {
    folder: "hunay/videos",
    overwrite: "true",
    public_id: publicId,
    timestamp,
  };
  const signature = cloudinary.utils.api_sign_request(
    paramsToSign,
    process.env.CLOUDINARY_API_SECRET!
  );
  return {
    signature,
    timestamp,
    publicId,
    apiKey: process.env.CLOUDINARY_API_KEY!,
    cloudName: process.env.CLOUDINARY_CLOUD_NAME!,
  };
}
