"use client";

import { usePathname } from "next/navigation";

/**
 * Wraps the site menu and the site footer in the root layout, and leaves
 * them out on `/invite/*`: that page is a full-screen navy poster page with
 * its own small header (WEB-INVITE-FALLBACK-1, approved mock-up).
 */
export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname?.startsWith("/invite/")) return null;
  return children;
}
