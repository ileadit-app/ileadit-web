import { PricingSection } from "@/components/marketing/PricingSection";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Pricing: free company step challenge pilots | ileadit",
  description:
    "Run a private ileadit competition for your colleagues, free in January. Up to 3 company pilots. Organisers see points, never step counts.",
  path: "/pricing",
});

/** Same content as the homepage's pricing section, so the two cannot drift. */
export default function Pricing() {
  return <PricingSection headingLevel="h1" />;
}
