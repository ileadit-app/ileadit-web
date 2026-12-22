import { HeroSection } from "@/components/marketing/HeroSection";
import { HowItWorksSection } from "@/components/marketing/HowItWorksSection";
import { AverageMechanicSection } from "@/components/marketing/AverageMechanicSection";
import { CompanySection } from "@/components/marketing/CompanySection";
import { PrivacySection } from "@/components/marketing/PrivacySection";
import { PricingSection } from "@/components/marketing/PricingSection";
import { DownloadSection } from "@/components/marketing/DownloadSection";
import { JsonLd } from "@/components/seo/JsonLd";
import { pageMetadata, SITE_NAME, SITE_URL } from "@/lib/seo";
import { PLAY_STORE_URL, APP_STORE_URL } from "@/lib/storeLinks";

const DESCRIPTION =
  "A step challenge anyone can win. ileadit is a game that requires movement to play: you're scored against your own average, never anyone else's step count.";

export const metadata = pageMetadata({
  title: "ileadit | The step challenge game anyone can win",
  description: DESCRIPTION,
  path: "/",
  socialTitle: "ileadit — Are you an average winner?",
});

const storeUrls = [PLAY_STORE_URL, APP_STORE_URL].filter((url) => url !== null);
const platforms = [PLAY_STORE_URL && "Android", APP_STORE_URL && "iOS"].filter(Boolean);

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      email: "hello@ileadit.co.uk",
      parentOrganization: { "@type": "Organization", name: "Kranthews Ltd", url: "https://kranthews.io" },
    },
    {
      "@type": "WebSite",
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "en-GB",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    ...(storeUrls.length > 0
      ? [
          {
            "@type": "MobileApplication",
            name: SITE_NAME,
            description: DESCRIPTION,
            applicationCategory: "GameApplication",
            operatingSystem: platforms.join(", "),
            installUrl: storeUrls,
            offers: { "@type": "Offer", price: "0", priceCurrency: "GBP" },
            publisher: { "@id": `${SITE_URL}/#organization` },
          },
        ]
      : []),
  ],
};

export default function Home() {
  return (
    <>
      <JsonLd data={STRUCTURED_DATA} />
      <HeroSection />
      <HowItWorksSection />
      <AverageMechanicSection />
      <CompanySection />
      <PrivacySection />
      <PricingSection />
      <DownloadSection />
    </>
  );
}
