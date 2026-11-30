import type { Metadata } from "next";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { ManageCompetitionsGate } from "@/components/admin/competitions/ManageCompetitionsGate";

// Admin-only page: kept out of search results. It is deliberately not in the
// public nav or the sitemap, and not in robots.txt either (a disallow line
// would advertise the path).
export const metadata: Metadata = {
  title: "Manage competitions",
  robots: { index: false, follow: false },
};

export default function AdminCompetitionsPage() {
  return (
    <ProtectedRoute>
      <ManageCompetitionsGate />
    </ProtectedRoute>
  );
}
