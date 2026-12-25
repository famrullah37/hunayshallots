import type { NextConfig } from "next";
import { readFileSync } from "fs";

// Security headers for every route. No strict script/style Content-Security-Policy on purpose:
// the site loads third-party scripts and frames (YouTube, Cloudinary, Umami). The CSP below only
// sets directives that break nothing: no plugins (<object>), no <base> rewriting, no framing by
// other sites, forms post only to this site, and http sub-resources are upgraded to https.
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'; upgrade-insecure-requests",
  },
  // Trial run of a script allow-list: reported in the browser console only, nothing is blocked.
  // Once no page reports a script it needs, move this into the policy above.
  {
    key: "Content-Security-Policy-Report-Only",
    value:
      "script-src 'self' 'unsafe-inline' https://analytics.hunayshallots.com https://upload-widget.cloudinary.com https://widget.cloudinary.com",
  },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(), microphone=(), browsing-topics=()" },
];

// App version (package.json) and build time (WIB), shown in the admin.
const { version } = JSON.parse(readFileSync("./package.json", "utf8"));
const buildTime = new Date().toLocaleString("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

// Only this site's own Cloudinary account: with "/**" anyone could have pictures from any account
// resized through this server. The name is a build arg (Dockerfile); without it all are allowed.
const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim();

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["ioredis"],
  poweredByHeader: false,
  // Signature, stamp and logo images (data URLs, up to ~300 KB each) are saved in one form.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
  env: { APP_VERSION: version, BUILD_TIME: buildTime },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // English-only export site: product URLs moved from /produk to /products.
  async redirects() {
    return [
      { source: "/produk", destination: "/products", permanent: true },
      { source: "/produk/:slug*", destination: "/products/:slug*", permanent: true },
      // The spec sheet is now a page edited in the admin (Pengaturan → Spec Sheet), printable to PDF.
      { source: "/hunay-spec-sheet.pdf", destination: "/spec-sheet", permanent: false },
      // Old Indonesian toggle; the Indonesian site is now bawanghunay.com.
      {
        source: "/",
        has: [{ type: "query", key: "lang", value: "id" }],
        destination: "https://bawanghunay.com/",
        permanent: true,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: cloudName ? `/${cloudName}/**` : "/**",
      },
    ],
  },
};

export default nextConfig;
