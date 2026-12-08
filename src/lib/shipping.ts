// Sender details printed on shipping labels (same business data as the site's Organization schema).
export const SENDER = {
  name: "Hunay · CV. Dua Putri Sholehah",
  phone: "0852-3365-8619",
  address: "Desa Tegalrejo RT/RW 002/003, Dusun Tesnan, Dringu, Probolinggo, Jawa Timur 67271",
};

export type LabelData = {
  orderNo: string;
  channel: string;
  date: string;
  name: string;
  phone: string;
  address: string;
  courier: string;
  /** Courier tracking number (no. resi), when already entered. */
  trackingNo?: string;
  items: { name: string; quantity: number }[];
  /** Grams; 0 = unknown. */
  weight: number;
  note: string;
};

/** Couriers offered when entering a tracking number (free text is allowed too). */
export const COURIERS = [
  "JNE", "J&T Express", "SiCepat", "AnterAja", "Pos Indonesia", "Ninja Xpress", "ID Express", "Lion Parcel",
  "SAP Express", "Wahana", "JNT Cargo", "GoSend", "GrabExpress", "Paxel", "DHL", "FedEx", "EMS (Pos)", "Kurir toko",
];

/** Public tracking page for a tracking number (cekresi.com covers most Indonesian couriers). */
export function trackingUrl(courier: string, trackingNo: string): string | null {
  const no = encodeURIComponent(trackingNo.trim());
  if (!no || /gosend|grab|kurir toko/i.test(courier)) return null;
  if (/dhl/i.test(courier)) return `https://www.dhl.com/id-en/home/tracking.html?tracking-id=${no}`;
  if (/fedex/i.test(courier)) return `https://www.fedex.com/fedextrack/?trknbr=${no}`;
  return `https://cekresi.com/?noresi=${no}`;
}

/** WhatsApp number from an Indonesian / international phone (08… → 628…). */
export const waDigits = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").replace(/^0/, "62");

/** Grams one piece weighs when shipped: with its packaging when known, otherwise the net weight. */
export const shippingWeight = (p: { weight: number; grossWeight?: number | null }) => (p.grossWeight && p.grossWeight > 0 ? p.grossWeight : p.weight);
