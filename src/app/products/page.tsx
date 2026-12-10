import { jsonLd } from "@/lib/json-ld";
import type { Metadata } from "next";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import WhatsAppFloat from "@/components/WhatsAppFloat";
import ProductCatalog from "@/components/ProductCatalog";
import { getProducts } from "@/actions/products";
import { publicProduct } from "@/lib/exportPrice";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://hunayshallots.com";

// Rendered per request: the Docker build has no database, so a build-time
// prerender would bake in an empty list until the first revalidation.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Fried Shallots, Fried Garlic & Sambal — All Products",
  description:
    "Explore Hunay's full product range: fried shallots, fried garlic, onion snacks, and premium sambal varieties. Halal, no preservatives, crispy from Probolinggo.",
  alternates: { canonical: `${BASE_URL}/products` },
  openGraph: {
    type: "website",
    url: `${BASE_URL}/products`,
    siteName: "Hunay",
    title: "All Products | Hunay",
    description:
      "Premium fried onions, snacks, and sambal from Hunay — halal, no preservatives, crispy.",
    images: [{ url: `${BASE_URL}/og-image.jpg`, width: 1200, height: 630, alt: "Hunay Products" }],
  },
};

export default async function ProdukPage() {
  const products = (await getProducts(true).catch(() => [])).map((p) => publicProduct(p));

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: BASE_URL },
      { "@type": "ListItem", position: 2, name: "Products", item: `${BASE_URL}/products` },
    ],
  };

  const itemListSchema = products.length > 0
    ? {
        "@context": "https://schema.org",
        "@type": "ItemList",
        itemListElement: products.map((p, i) => ({
          "@type": "ListItem",
          position: i + 1,
          name: p.nameEn || p.nameId,
          url: `${BASE_URL}/products/${p.slug}`,
        })),
      }
    : null;

  return (
    <div className="min-h-screen bg-gray-50">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }}
      />
      {itemListSchema && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(itemListSchema) }}
        />
      )}
      <Header />
      <ProductCatalog products={products.length > 0 ? products : undefined} />
      <Footer />
      <WhatsAppFloat />
    </div>
  );
}
