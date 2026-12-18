// Paket satuan: a small pack (e.g. 50 gr of one flavour) packed by its own PO and kept in
// stock, then used in the recipe of a box. Never sold on its own: not on the website, not in
// the POS, not in manual orders.

/** Product category of a paket satuan. */
export const PAKET_CATEGORY = "paket";

export const isPaket = (category: string | null | undefined) => category === PAKET_CATEGORY;

/**
 * May this material go in a packing recipe? Production output and packaging, yes. A raw
 * material only when it is added while packing (bumbu); onion and oil are used at Catat Goreng.
 */
export const packable = (m: { kind: string; usedInPacking?: boolean | null }) => m.kind !== "bahan_baku" || !!m.usedInPacking;

/** Raw materials weighed at Catat Goreng: everything raw except what is added while packing. */
export const usedAtFrying = (m: { kind: string; usedInPacking?: boolean | null }) => m.kind === "bahan_baku" && !m.usedInPacking;
