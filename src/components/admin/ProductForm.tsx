"use client";

import { useState } from "react";
import CloudinaryUpload from "./CloudinaryUpload";
import type { Product } from "@/generated/prisma/client";
import { normalizeItemCode } from "@/lib/item-code";

const CATEGORIES = [
  { value: "bawang-putih", labelId: "Bawang Putih", labelEn: "Fried Garlic" },
  { value: "bawang-merah", labelId: "Bawang Merah", labelEn: "Fried Shallot" },
  { value: "sambal", labelId: "Sambal", labelEn: "Sambal Sauce" },
  { value: "dagangan", labelId: "Barang dagangan", labelEn: "Other goods" },
  { value: "paket", labelId: "Paket satuan (isi box, tidak dijual)", labelEn: "Pack inside a box" },
];

interface Props {
  product?: Product;
  action: (formData: FormData) => Promise<void>;
  submitLabel?: string;
  /** Admin only: undefined hides the HPP field (production team does not see cost prices). */
  costPrice?: number | null;
  /** Cloudinary API key for signed photo uploads. */
  uploadKey?: string;
  /** Kode barang already used by other products and materials (upper case): warned while typing. */
  takenCodes?: string[];
}

export default function ProductForm({ product, action, submitLabel = "Simpan", costPrice, uploadKey, takenCodes = [] }: Props) {
  const [imageUrl, setImageUrl] = useState(product?.imageUrl || "");
  const [code, setCode] = useState(product?.code ?? "");
  const codeTaken = !!code && takenCodes.includes(normalizeItemCode(code));

  return (
    <form action={action} className="space-y-6 max-w-2xl">
      <input type="hidden" name="imageUrl" value={imageUrl} />

      <div className="max-w-xs">
        <label className="block text-sm font-medium text-gray-700 mb-1">Kode Barang</label>
        <input
          name="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={20}
          placeholder="kosong = otomatis (mis. BM-001)"
          aria-invalid={codeTaken}
          className={`w-full border rounded-lg px-3 py-2 font-mono uppercase focus:outline-none focus:ring-2 ${codeTaken ? "border-red-500 focus:ring-red-500" : "border-gray-300 focus:ring-green-500"}`}
        />
        {codeTaken ? (
          <p className="text-xs font-semibold text-red-600 mt-1">Kode {normalizeItemCode(code)} sudah dipakai barang lain. Ganti, atau kosongkan supaya dibuat otomatis.</p>
        ) : (
          <p className="text-xs text-gray-400 mt-1">Huruf, angka dan tanda -. Tidak boleh sama dengan produk atau bahan lain</p>
        )}
      </div>

      {/* bawanghunay.com reads nameId/descriptionId from this dashboard (/api/internal/products),
          so both languages are entered here. */}
      <fieldset className="space-y-4 rounded-xl border border-gray-200 p-4">
        <legend className="px-2 text-sm font-semibold text-gray-800">🇮🇩 Bahasa Indonesia — tampil di bawanghunay.com</legend>
        <Field label="Nama Produk" name="nameId" defaultValue={product?.nameId || ""} required />
        <Textarea label="Deskripsi Produk" name="descriptionId" defaultValue={product?.descriptionId || ""} />
      </fieldset>

      <fieldset className="space-y-4 rounded-xl border border-gray-200 p-4">
        <legend className="px-2 text-sm font-semibold text-gray-800">🇬🇧 English — shown on hunayshallots.com</legend>
        <Field label="Product Name" name="nameEn" defaultValue={product?.nameEn || ""} required />
        <Textarea label="Product Description" name="descriptionEn" defaultValue={product?.descriptionEn || ""} />
      </fieldset>

      {/* Shared fields */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Harga (IDR)</label>
          <input
            name="price"
            type="number"
            defaultValue={product?.price}
            required
            min={0}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-400 mt-1">Harga eceran, dipakai bawanghunay.com</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Harga Ekspor (IDR) <span className="text-gray-400 font-normal">(opsional)</span>
          </label>
          <input
            name="exportPrice"
            type="number"
            defaultValue={product?.exportPrice ?? ""}
            min={0}
            placeholder="kosong = sama dengan harga"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-400 mt-1">Dipakai hunayshallots.com, tampil dalam USD sesuai kurs</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Harga Reseller (IDR) <span className="text-gray-400 font-normal">(opsional)</span>
          </label>
          <input
            name="resellerPrice"
            type="number"
            defaultValue={product?.resellerPrice ?? ""}
            min={0}
            placeholder="kosong = sama dengan harga"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-400 mt-1">Otomatis dipakai di pesanan Reseller / B2B dan Quotation. Tidak tampil di website</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Berat bersih / isi <span className="text-gray-400 font-normal">(gram)</span>
          </label>
          <input
            name="weight"
            type="number"
            defaultValue={product?.weight ?? 0}
            required
            min={0}
            placeholder="contoh: 250"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-400 mt-1">Isi produk, tampil di website (mis. Toples 250 gr)</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Berat dengan kemasan <span className="text-gray-400 font-normal">(gram, ditimbang)</span>
          </label>
          <input
            name="grossWeight"
            type="number"
            defaultValue={product?.grossWeight ?? ""}
            min={0}
            placeholder="contoh: 270"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-400 mt-1">Untuk ongkir &amp; label resi. Kosong = sama dengan berat bersih</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Kategori</label>
          <select
            name="category"
            defaultValue={product?.category || "bawang-putih"}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.labelId} / {c.labelEn}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-400 mt-1">
            Paket satuan (mis. 50 gr satu rasa) dikemas lewat PO lalu dipakai di resep box. Tidak tampil di website, POS
            maupun pesanan, walaupun dicentang di bawah.
          </p>
        </div>
      </div>

      {costPrice !== undefined && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <label className="block text-sm font-medium text-gray-800 mb-1">
            HPP / Harga Modal per pcs (IDR) <span className="text-gray-500 font-normal">— hanya terlihat oleh Admin</span>
          </label>
          <input
            name="costPrice"
            type="number"
            min={0}
            defaultValue={costPrice ?? ""}
            placeholder="contoh: 18000"
            className="w-full md:w-1/2 border border-gray-300 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-green-500"
          />
          <p className="text-xs text-gray-600 mt-1">
            Bahan baku + minyak + gas + kemasan untuk 1 pcs. Dipakai untuk menghitung laba kotor di Keuangan. Ubah jika harga
            bahan naik/turun. Tidak tampil di website.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="Urutan Tampil" name="sortOrder" type="number" defaultValue={String(product?.sortOrder ?? 0)} />
      </div>

      <Field
        label="Custom Pesan WhatsApp (opsional)"
        name="whatsappText"
        defaultValue={product?.whatsappText || ""}
        placeholder="Hello, I'd like to order..."
      />

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Kata Kunci SEO <span className="text-gray-400 font-normal">(pisahkan dengan koma)</span>
        </label>
        <input
          name="keywords"
          type="text"
          defaultValue={product?.keywords || ""}
          placeholder="fried shallot, fried garlic, halal snack"
          className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">Foto Produk</label>
        <CloudinaryUpload value={imageUrl} onChange={setImageUrl} label="Upload Foto" apiKey={uploadKey} />
      </div>

      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          id="isActive"
          name="isActive"
          value="true"
          defaultChecked={product?.isActive ?? true}
          className="w-4 h-4 accent-green-600"
        />
        <label htmlFor="isActive" className="text-sm font-medium text-gray-700">
          Tampilkan produk di website
        </label>
      </div>

      <div className="flex items-center gap-3">
        <input
          type="checkbox"
          id="showInPos"
          name="showInPos"
          value="true"
          defaultChecked={product?.showInPos ?? true}
          className="w-4 h-4 accent-green-600"
        />
        <label htmlFor="showInPos" className="text-sm font-medium text-gray-700">
          Tampilkan di Kasir (POS){" "}
          <span className="font-normal text-gray-500">— hilangkan centang untuk produk yang hanya dijual online</span>
        </label>
      </div>

      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          id="flavored"
          name="flavored"
          value="true"
          defaultChecked={!!product?.flavored}
          className="w-4 h-4 mt-0.5 accent-green-600"
        />
        <label htmlFor="flavored" className="text-sm font-medium text-gray-700">
          Produk berasa (mis. Ayam Bakar, Barbeque){" "}
          <span className="font-normal text-gray-500">
            — resep kemasnya wajib berisi bumbu (bahan baku bertanda Dipakai saat kemas). Kosongkan untuk rasa Original dan
            untuk box yang berisi paket satuan.
          </span>
        </label>
      </div>

      <div className="flex items-center gap-3 pt-2 border-t border-gray-100">
        <button
          type="submit"
          disabled={codeTaken}
          className="px-6 py-2 bg-green-700 text-white rounded-lg font-medium hover:bg-green-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function Field({
  label, name, defaultValue, required, type = "text", placeholder,
}: {
  label: string; name: string; defaultValue?: string; required?: boolean; type?: string; placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        placeholder={placeholder}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500"
      />
    </div>
  );
}

function Textarea({ label, name, defaultValue }: { label: string; name: string; defaultValue?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <textarea
        name={name}
        defaultValue={defaultValue}
        rows={4}
        className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
      />
    </div>
  );
}
