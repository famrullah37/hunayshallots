import { requirePermission } from "@/actions/auth";

// Orders, stock, quote requests and products: every team role signs in here; each page
// then checks its own permission (see @/lib/roles).
export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("viewOrders");
  return children;
}
