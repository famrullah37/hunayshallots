"use client";

import { useState } from "react";
import CloudinaryUpload from "./CloudinaryUpload";
import type { BlogPost } from "@/generated/prisma/client";

interface Props {
  post?: BlogPost;
  action: (formData: FormData) => Promise<void>;
  submitLabel?: string;
  uploadKey?: string;
}

export default function BlogForm({ post, action, submitLabel = "Simpan", uploadKey }: Props) {
  const [coverImage, setCoverImage] = useState(post?.coverImage || "");
  const [isPublished, setIsPublished] = useState(post?.isPublished ?? false);
  const [titleEn, setTitleEn] = useState(post?.titleEn || "");

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="coverImage" value={coverImage} />
      <input type="hidden" name="isPublished" value={String(isPublished)} />
      {/* titleId is required in the database (in case the ID sister site still
          reads it) but this admin only writes English content now, so mirror
          the English title into it rather than asking the admin to type it twice. */}
      <input type="hidden" name="titleId" value={titleEn} />

      <Field
        label="Article Title"
        name="titleEn"
        value={titleEn}
        onChange={setTitleEn}
        required
      />
      <Textarea label="Excerpt" name="excerptEn" defaultValue={post?.excerptEn || ""} rows={2} />
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Content — Markdown
        </label>
        <textarea
          name="contentEn"
          defaultValue={post?.contentEn || ""}
          rows={16}
          className="w-full border border-gray-300 rounded-lg px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-y"
          placeholder="Write content in Markdown format..."
        />
      </div>

      {/* Shared: Keywords */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Kata Kunci SEO <span className="text-gray-400 font-normal">(pisahkan dengan koma)</span>
        </label>
        <input
          name="keywords"
          type="text"
          defaultValue={post?.keywords || ""}
          placeholder="fried shallot recipe, crispy fried onion, halal snack"
          className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      {/* Shared: Cover Image */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">Cover Image</label>
        <CloudinaryUpload value={coverImage} onChange={setCoverImage} label="Upload Cover" apiKey={uploadKey} />
      </div>

      {/* Shared: Publish toggle */}
      <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-lg">
        <button
          type="button"
          onClick={() => setIsPublished(!isPublished)}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
            isPublished ? "bg-green-600" : "bg-gray-300"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              isPublished ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
        <span className="text-sm font-medium text-gray-700">
          {isPublished ? "✅ Published — tampil di website" : "📝 Draft — tidak tampil di website"}
        </span>
      </div>

      <div className="flex items-center gap-3 pt-2 border-t border-gray-100">
        <button
          type="submit"
          className="px-6 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function Field({ label, name, value, onChange, required }: {
  label: string; name: string; value: string; onChange: (v: string) => void; required?: boolean;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
      />
    </div>
  );
}

function Textarea({ label, name, defaultValue, rows = 3 }: {
  label: string; name: string; defaultValue?: string; rows?: number;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <textarea
        name={name}
        defaultValue={defaultValue}
        rows={rows}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
      />
    </div>
  );
}
