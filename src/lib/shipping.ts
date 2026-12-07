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
  items: { name: string; quantity: number }[];
  /** Grams; 0 = unknown. */
  weight: number;
  note: string;
};
