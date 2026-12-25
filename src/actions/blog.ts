"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/actions/auth";
import { logActivity } from "@/lib/activity";

function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

async function uniqueSlug(base: string) {
  const slug = toSlug(base);
  const existing = await prisma.blogPost.findUnique({ where: { slug } });
  if (!existing) return slug;
  return `${slug}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createPost(formData: FormData) {
  const user = await requireAdmin();
  const titleEn = formData.get("titleEn") as string;
  const slug = await uniqueSlug(titleEn);

  const post = await prisma.blogPost.create({
    data: {
      titleId: formData.get("titleId") as string,
      titleEn,
      slug,
      contentId: (formData.get("contentId") as string) || null,
      contentEn: (formData.get("contentEn") as string) || null,
      excerptId: (formData.get("excerptId") as string) || null,
      excerptEn: (formData.get("excerptEn") as string) || null,
      coverImage: (formData.get("coverImage") as string) || null,
      keywords: (formData.get("keywords") as string) || null,
      isPublished: formData.get("isPublished") === "true",
      publishedAt:
        formData.get("isPublished") === "true" ? new Date() : null,
    },
  });
  await logActivity("sistem", "tambah artikel", `${post.titleEn || post.titleId}${post.isPublished ? " · terbit" : " · draft"}`, post.id, user);
  revalidatePath("/admin/blog");
  revalidatePath("/blog");
  redirect("/admin/blog");
}

export async function updatePost(id: string, formData: FormData) {
  const user = await requireAdmin();
  const isPublished = formData.get("isPublished") === "true";
  const existing = await prisma.blogPost.findUnique({ where: { id } });

  const post = await prisma.blogPost.update({
    where: { id },
    data: {
      titleId: formData.get("titleId") as string,
      titleEn: formData.get("titleEn") as string,
      contentId: (formData.get("contentId") as string) || null,
      contentEn: (formData.get("contentEn") as string) || null,
      excerptId: (formData.get("excerptId") as string) || null,
      excerptEn: (formData.get("excerptEn") as string) || null,
      coverImage: (formData.get("coverImage") as string) || null,
      keywords: (formData.get("keywords") as string) || null,
      isPublished,
      publishedAt:
        isPublished && !existing?.publishedAt ? new Date() : existing?.publishedAt,
    },
  });
  const visibility = existing && existing.isPublished !== post.isPublished ? (post.isPublished ? " · diterbitkan" : " · jadi draft") : "";
  await logActivity("sistem", "ubah artikel", `${post.titleEn || post.titleId}${visibility}`, id, user);
  revalidatePath("/admin/blog");
  revalidatePath("/blog");
  redirect("/admin/blog");
}

export async function deletePost(id: string) {
  const user = await requireAdmin();
  const gone = await prisma.blogPost.delete({ where: { id } });
  await logActivity("sistem", "hapus artikel", gone.titleEn || gone.titleId, id, user);
  revalidatePath("/admin/blog");
  revalidatePath("/blog");
}

