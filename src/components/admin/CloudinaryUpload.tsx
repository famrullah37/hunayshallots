"use client";

import { useState } from "react";
import { CldUploadWidget } from "next-cloudinary";
import Image from "next/image";

interface Props {
  value?: string;
  onChange: (url: string) => void;
  label?: string;
  /** Cloudinary API key (public, not the secret): with it uploads are signed by the server. */
  apiKey?: string;
}

export default function CloudinaryUpload({ value, onChange, label = "Upload Image", apiKey }: Props) {
  const [error, setError] = useState<string | null>(null);
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

  return (
    <div className="space-y-2">
      {!cloudName && (
        <p className="text-sm text-red-600">
          Cloudinary belum dikonfigurasi (NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME kosong). Upload tidak akan berfungsi.
        </p>
      )}
      <CldUploadWidget
        uploadPreset={process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "hunay_uploads"}
        // Signed by /api/admin/cloudinary-sign (signed-in team only) when the key is known.
        {...(apiKey && cloudName ? { signatureEndpoint: "/api/admin/cloudinary-sign", config: { cloud: { cloudName, apiKey } } } : {})}
        onOpen={() => setError(null)}
        onSuccess={(result) => {
          if (result.info && typeof result.info === "object" && "secure_url" in result.info) {
            onChange(result.info.secure_url as string);
          }
        }}
        onError={(err) => {
          const message = typeof err === "string" ? err : err?.statusText || "Upload gagal";
          console.error("[CloudinaryUpload] upload error:", err);
          setError(message);
        }}
        // Cloudinary's plan takes images up to 10 MB. The widget shrinks big photos in the browser
        // before sending them (at most 2400 px on the long side, usually well under 5 MB), so a
        // phone or camera photo still goes through; smaller images are sent as they are.
        options={{
          maxFiles: 1,
          resourceType: "image",
          clientAllowedFormats: ["jpg", "jpeg", "png", "webp"],
          maxImageWidth: 2400,
          maxImageHeight: 2400,
          validateMaxWidthHeight: false,
        }}
      >
        {({ open }) => (
          <button
            type="button"
            onClick={() => open()}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition text-sm font-medium"
          >
            {label}
          </button>
        )}
      </CldUploadWidget>
      <p className="text-xs text-gray-500">JPG, PNG atau WebP. Foto besar diperkecil otomatis sebelum diupload (maks. 2400 px).</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {value && (
        <div className="relative w-40 h-40 rounded-lg overflow-hidden border border-gray-200">
          <Image src={value} alt="Preview" fill className="object-cover" />
        </div>
      )}
    </div>
  );
}
