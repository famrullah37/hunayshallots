import { NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { getCurrentUser } from "@/actions/auth";
import { can } from "@/lib/roles";

// Signs image uploads from the admin (product photos, blog covers), so only a signed-in team
// member with product access can upload to the Cloudinary account. Once the upload preset is set
// to "Signed" in Cloudinary, unsigned uploads from anyone else are refused there.
const PRESET = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || "hunay_uploads";
// The widget only sends these; anything else (public_id, overwrite, ...) could replace other files.
const ALLOWED = new Set(["timestamp", "upload_preset", "source"]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !(can(user.role, "products") || user.role === "admin")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!secret) return NextResponse.json({ error: "Cloudinary belum dikonfigurasi" }, { status: 500 });

  const body = (await req.json().catch(() => null)) as { paramsToSign?: Record<string, unknown> } | null;
  const params = body?.paramsToSign;
  if (!params || typeof params !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const keys = Object.keys(params);
  if (keys.some((k) => !ALLOWED.has(k))) return NextResponse.json({ error: `Parameter tidak diizinkan: ${keys.filter((k) => !ALLOWED.has(k)).join(", ")}` }, { status: 400 });
  if (params.upload_preset !== PRESET) return NextResponse.json({ error: "Preset tidak dikenal" }, { status: 400 });
  const ts = Number(params.timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 3600) return NextResponse.json({ error: "Timestamp tidak valid" }, { status: 400 });

  const signature = cloudinary.utils.api_sign_request(params as Record<string, string | number>, secret);
  return NextResponse.json({ signature });
}
