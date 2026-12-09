// Vendor helpers shared by the server actions (no imports: safe anywhere).

/** Name as compared for duplicates: case, dots / commas / quotes and extra spaces ignored. */
export const vendorKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[.,'"`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Phone as compared for duplicates: digits only, +62 / 62 → 0. */
export const phoneKey = (phone: string | null | undefined) => {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.startsWith("62") ? `0${d.slice(2)}` : d;
};
