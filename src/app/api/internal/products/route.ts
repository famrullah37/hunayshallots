// Read-only product feed for bawanghunay.com (Indonesian retail site, separate codebase),
// so products are entered once, here in /admin/products. Reached over the shared Docker
// network and protected with BAWANGHUNAY_API_KEY (= INTERNAL_API_KEY in bawanghunay.com's .env).
// Outside the /admin middleware because it uses the key, not the login cookie.

import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getProducts } from "@/actions/products";

function authorized(req: Request): boolean {
  const key = process.env.BAWANGHUNAY_API_KEY;
  if (!key) return false; // feed is off until the key is set
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const products = await getProducts(true);
    return NextResponse.json(
      products.map((p) => ({
        slug: p.slug,
        nameId: p.nameId,
        descriptionId: p.descriptionId,
        price: p.price,
        category: p.category,
        imageUrl: p.imageUrl,
        weight: p.weight,
        // With packaging, for shipping costs (null = same as weight).
        grossWeight: p.grossWeight,
        keywords: p.keywords,
      })),
    );
  } catch {
    return NextResponse.json({ error: "Failed to read products" }, { status: 500 });
  }
}
