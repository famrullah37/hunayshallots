// Product Specification Sheet (public at /spec-sheet, printable to PDF). Its text is edited by the
// admin in Pengaturan → Spec Sheet and kept in SiteSettings; until then the defaults below are used.
//
// Body format, one line each:
//   # Heading            → section heading
//   Label | Value        → a row of that section's table
//   any other text       → a paragraph
// Blank lines are ignored.

import { prisma } from "@/lib/prisma";
import { CERTIFICATES, COMPANY_NAME, MARKETS, MONTHLY_CAPACITY, MOQ } from "@/lib/company";
import { CONTACT_EMAIL, WA_DISPLAY } from "@/lib/contact";

export const SPEC_SHEET_KEY = "spec_sheet";

export type SpecSheet = { title: string; subtitle: string; body: string; footer: string };

export type SpecBlock =
  | { type: "heading"; text: string }
  | { type: "rows"; rows: { label: string; value: string }[] }
  | { type: "text"; text: string };

export const SPEC_LIMITS = { title: 120, subtitle: 300, body: 12_000, footer: 500 };

export function defaultSpecSheet(): SpecSheet {
  const certs = CERTIFICATES.map((c) => (c.name === "FDA" ? "US FDA registered" : c.name));
  return {
    title: "Product Specification Sheet",
    subtitle: `Crispy fried shallots & fried garlic — ${COMPANY_NAME}, Probolinggo, East Java, Indonesia`,
    body: [
      "# Products",
      "Fried shallots | Bawang merah goreng. Made from 100% biru lancor shallots.",
      "Fried garlic | Bawang putih goreng. Made from selected garlic.",
      "Private label / OEM | Production under the buyer's brand and packaging.",
      "",
      "# Specification",
      "Raw material | Biru lancor shallots grown in Probolinggo, East Java (raw water content 62–65%)",
      "Ingredients | Shallots or garlic, coconut oil, salt",
      "Additives | No flour, no artificial preservatives",
      "Diet | Halal, vegetarian, vegan",
      "Shelf life | 6–12 months unopened (vacuum packed)",
      "Storage | Cool, dry place. After opening keep in an airtight container; do not refrigerate.",
      "Retail packs | Pouch 100 g · Jar 150 g · Bottle 75 g",
      "Bulk packs | On request",
      "HS code | On request",
      "",
      "# Commercial terms",
      `Minimum order (MOQ) | ${MOQ}`,
      `Production capacity | ${MONTHLY_CAPACITY} per month`,
      "Incoterms / port | On request (e.g. FOB / CIF)",
      "Lead time | On request",
      "Payment terms | On request",
      "Samples | Available on request",
      "",
      "# Certifications",
      `${certs.join(" · ")}. Certificate copies supplied with quotations.`,
      "",
      "# Export markets",
      MARKETS.map((m) => m.name).join(" · "),
      "",
      "# Contact",
      `Web: hunayshallots.com/wholesale · Email: ${CONTACT_EMAIL} · WhatsApp: ${WA_DISPLAY}`,
      "Address: Desa Tegalrejo RT/RW 002/003, Dusun Tesnan, Dringu, Probolinggo 67271, East Java, Indonesia",
    ].join("\n"),
    footer: "Specifications may change with crop season. Please confirm current terms in your quotation.",
  };
}

export async function getSpecSheet(): Promise<SpecSheet & { custom: boolean }> {
  const fallback = defaultSpecSheet();
  const row = await prisma.siteSettings.findUnique({ where: { key: SPEC_SHEET_KEY } }).catch(() => null);
  if (!row) return { ...fallback, custom: false };
  try {
    const v = JSON.parse(row.value) as Partial<SpecSheet>;
    const str = (x: unknown, d: string) => (typeof x === "string" ? x : d);
    return {
      title: str(v.title, fallback.title) || fallback.title,
      subtitle: str(v.subtitle, fallback.subtitle),
      body: str(v.body, fallback.body),
      footer: str(v.footer, fallback.footer),
      custom: true,
    };
  } catch {
    return { ...fallback, custom: false };
  }
}

/** Body text → headings, tables (consecutive "Label | Value" lines) and paragraphs. */
export function parseSpecBody(body: string): SpecBlock[] {
  const blocks: SpecBlock[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const text = line.replace(/^#+\s*/, "");
      if (text) blocks.push({ type: "heading", text });
      continue;
    }
    const bar = line.indexOf("|");
    if (bar > 0) {
      const row = { label: line.slice(0, bar).trim(), value: line.slice(bar + 1).trim() };
      const last = blocks[blocks.length - 1];
      if (last?.type === "rows") last.rows.push(row);
      else blocks.push({ type: "rows", rows: [row] });
      continue;
    }
    blocks.push({ type: "text", text: line });
  }
  return blocks;
}
