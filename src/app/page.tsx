import { jsonLd } from "@/lib/json-ld";
import Header from "@/components/Header";
import HeroSection from "@/components/HeroSection";
import CompanyHighlights from "@/components/CompanyHighlights";
import ProductCategories from "@/components/ProductCategories";
import B2BSolutions from "@/components/B2BSolutions";
import WhyHunaySection from "@/components/WhyHunaySection";
import ProductionSection from "@/components/ProductionSection";
import ExportSection from "@/components/ExportSection";
import TrustSection from "@/components/TrustSection";
import QuotationSection from "@/components/QuotationSection";
import LatestArticles from "@/components/LatestArticles";
import Footer from "@/components/Footer";
import WhatsAppFloat from "@/components/WhatsAppFloat";
import type { Metadata } from "next";
import { getGalleryVideos } from "@/actions/videos";
import { getPosts } from "@/actions/blog";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://hunayshallots.com";

// Rendered per request: the Docker build has no database, so a build-time
// prerender would bake in an empty list until the first revalidation.
export const dynamic = "force-dynamic";

// Brand first: the root layout's "%s | Hunay" template does not apply to the homepage, and
// "hunay" searches (the top query) showed a title without the brand name.
// Kept under ~60 characters so Google shows it in full.
const TITLE = "Hunay – Fried Shallot Manufacturer & Exporter, Indonesia";
const DESCRIPTION =
  "Manufacturer & exporter of fried shallots, fried garlic and sambal from Indonesia. Halal, HACCP, ISO 9001. Bulk, OEM & private label. Request a quote.";

// Canonical & hreflang khusus homepage — jangan di root layout,
// karena akan diwarisi semua halaman dan membuat Google menganggapnya duplikat homepage
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    url: BASE_URL,
    siteName: "Hunay",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og-image.jpg", width: 1200, height: 630, alt: "Hunay premium fried shallots — export quality from Indonesia" }],
  },
  alternates: {
    canonical: BASE_URL,
    languages: {
      en: BASE_URL,
      // Indonesian-market site (separate domain). Needs the reciprocal tag on bawanghunay.com.
      id: "https://bawanghunay.com",
      "x-default": BASE_URL,
    },
  },
};

// WebPage schema is homepage-only (it describes this URL, so it must not live in the root layout).
const webPageSchema = {
  "@context": "https://schema.org",
  "@type": "WebPage",
  "@id": `${BASE_URL}/#webpage`,
  url: BASE_URL,
  name: TITLE,
  inLanguage: "en",
  isPartOf: { "@id": `${BASE_URL}/#website` },
  about: { "@id": `${BASE_URL}/#organization` },
  description: DESCRIPTION,
  primaryImageOfPage: { "@type": "ImageObject", url: `${BASE_URL}/og-image.jpg`, width: 1200, height: 630 },
};

export default async function Home() {
  const [galleryVideos, posts] = await Promise.all([
    getGalleryVideos(),
    // Same rule as /blog: English-only domain, so skip posts without English content.
    getPosts(true).then((p) => p.filter((post) => post.contentEn?.trim()).slice(0, 3)).catch(() => []),
  ]);

  return (
    <div className="min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(webPageSchema) }} />
      <Header />
      <HeroSection />
      <CompanyHighlights />
      <ProductCategories />
      <B2BSolutions />
      <WhyHunaySection />
      <ProductionSection galleryVideos={galleryVideos} />
      <ExportSection />
      <TrustSection />
      <QuotationSection />
      <LatestArticles posts={posts} />
      <Footer />
      <WhatsAppFloat />
    </div>
  );
}
