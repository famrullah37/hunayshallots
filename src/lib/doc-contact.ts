// Phone printed in the letterhead of invoices and quotations: the admin who handles buyers.
// Set in Pengaturan; until then the business number of the shipping labels (SENDER) is used.

import { prisma } from "@/lib/prisma";
import { SENDER } from "@/lib/shipping";

export const DOC_PHONE_KEY = "doc_phone";

export async function getDocPhone(): Promise<string> {
  const row = await prisma.siteSettings.findUnique({ where: { key: DOC_PHONE_KEY } });
  return row?.value || SENDER.phone;
}
