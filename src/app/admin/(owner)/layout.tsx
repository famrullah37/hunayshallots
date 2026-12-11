import { requirePermission } from "@/actions/auth";

// Owner area: the dashboard and financial reports are open to finance and the director too;
// admin-only pages (settings, team, blog, videos, quotation, voucher) check requireAdmin themselves.
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("viewFinance");
  return children;
}
