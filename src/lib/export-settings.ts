// Exporter data printed on export documents, set in Pengaturan -> Ekspor. The bank account
// number is stored encrypted like the other account numbers.

import { prisma } from "@/lib/prisma";
import { decryptField } from "@/lib/field-crypto";

export const EXPORT_KEYS = {
  bankName: "export_bank_name",
  bankAccount: "export_bank_account",
  bankHolder: "export_bank_holder",
  swift: "export_swift",
  bankAddress: "export_bank_address",
  nib: "export_nib",
  incoterm: "export_incoterm",
  port: "export_port",
  terms: "export_terms",
  leadTime: "export_lead_time",
} as const;

export type ExportSettings = Record<keyof typeof EXPORT_KEYS, string>;

export async function getExportSettings(): Promise<ExportSettings> {
  const rows = await prisma.siteSettings.findMany({ where: { key: { in: Object.values(EXPORT_KEYS) } } });
  const out = {} as ExportSettings;
  for (const [field, key] of Object.entries(EXPORT_KEYS) as [keyof typeof EXPORT_KEYS, string][]) {
    const v = rows.find((r) => r.key === key)?.value ?? "";
    out[field] = field === "bankAccount" ? (decryptField(v) ?? "") : v;
  }
  if (!out.incoterm) out.incoterm = "FOB";
  if (!out.port) out.port = "Tanjung Perak, Surabaya, Indonesia";
  return out;
}
