import type { Metadata } from "next";

export const SITE_URL = "https://ileadit.co.uk";
export const SITE_NAME = "ileadit";

/**
 * Full metadata for one public page: title, description, its own canonical
 * address and its own link preview.
 *
 * Next replaces `openGraph`/`twitter` whole rather than merging them with the
 * root layout's, so a page that sets only `title` is shared (and described to
 * search engines) as the homepage. Each public page calls this instead. The
 * preview image is named explicitly for the same reason.
 *
 * The canonical is per page and must never move to the root layout, where
 * every page would inherit it and claim to be the homepage.
 */
export function pageMetadata({
  title,
  description,
  path,
  socialTitle = title,
}: {
  title: string;
  description: string;
  path: `/${string}`;
  socialTitle?: string;
}): Metadata {
  const images = [{ url: "/opengraph-image", width: 1200, height: 630, alt: "ileadit: Beat your own average. Win the game." }];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_GB",
      title: socialTitle,
      description,
      url: path,
      images,
    },
    twitter: { card: "summary_large_image", title: socialTitle, description, images },
  };
}
