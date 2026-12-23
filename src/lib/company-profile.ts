// Company profile on printed documents (invoice, quotation): the legal entity, not a brand, so
// one letterhead and one stamp serve every brand. Brands are listed under the name. Server only.

import { prisma } from "@/lib/prisma";

export const COMPANY_KEYS = { logo: "company_logo", brands: "company_brands", stampAuto: "stamp_auto" } as const;

export type CompanyProfile = { logo: string | null; brands: string; stampAuto: boolean };

export async function getCompanyProfile(): Promise<CompanyProfile> {
  const rows = await prisma.siteSettings.findMany({ where: { key: { in: Object.values(COMPANY_KEYS) } } });
  const get = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
  return { logo: get(COMPANY_KEYS.logo), brands: get(COMPANY_KEYS.brands) ?? "Hunay", stampAuto: get(COMPANY_KEYS.stampAuto) === "1" };
}
