import { notFound } from "next/navigation";
import ProductDetail from "@/components/ProductDetail";
import { getProductBySlug, getProducts } from "@/actions/products";
import { publicProduct } from "@/lib/exportPrice";

// Rendered per request: the Docker build has no database to prerender from.
export const dynamic = "force-dynamic";

export default async function ProductDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const found = await getProductBySlug(slug).catch(() => null);
  if (!found) notFound();
  const product = publicProduct(found);

  const related = product.category
    ? (await getProducts(true).catch(() => []))
        .filter((p) => p.category === product.category && p.id !== product.id)
        .slice(0, 4)
        .map((p) => publicProduct(p))
    : [];

  return <ProductDetail product={product} related={related} />;
}
