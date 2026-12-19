// Readers for pages and API routes. Kept out of "use server" files on purpose: every export of
// such a file is an action anyone can call, and these return whole rows (stock, reseller price,
// drafts) that only server code may filter (publicProduct, publishedOnly).

import { prisma } from "@/lib/prisma";
import { DEFAULT_VIDEOS } from "@/lib/video-defaults";

export async function getProducts(activeOnly = false) {
  return prisma.product.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

/** A product shown on the website; hidden ones (POS-only, paket satuan) are not found. */
export async function getProductBySlug(slug: string) {
  return prisma.product.findFirst({ where: { slug, isActive: true } });
}

export async function getPosts(publishedOnly = false) {
  return prisma.blogPost.findMany({
    where: publishedOnly ? { isPublished: true } : undefined,
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
  });
}

export async function getPostBySlug(slug: string) {
  return prisma.blogPost.findUnique({ where: { slug } });
}

export async function getGalleryVideos() {
  try {
    const rows = await prisma.galleryVideo.findMany({ orderBy: { slot: "asc" } });
    return DEFAULT_VIDEOS.map((def) => {
      const row = rows.find((r) => r.slot === def.slot);
      return {
        slot: def.slot,
        titleId: row?.titleId ?? def.titleId,
        titleEn: row?.titleEn ?? def.titleEn,
        videoUrl: row?.videoUrl ?? def.videoUrl,
      };
    });
  } catch {
    return DEFAULT_VIDEOS;
  }
}
