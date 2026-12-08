// Shared by the quotation pages (server and client).
export const QUOTATION_STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-gray-100 text-gray-700" },
  terkirim: { label: "Terkirim", className: "bg-blue-100 text-blue-700" },
  diterima: { label: "Diterima", className: "bg-green-100 text-green-700" },
  ditolak: { label: "Ditolak", className: "bg-red-100 text-red-700" },
};

export const DEFAULT_PAYMENT_TERMS = "Transfer 100% sebelum barang dikirim";
export const DEFAULT_VALID_DAYS = 14;
