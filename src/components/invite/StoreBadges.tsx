import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/storeLinks";

/**
 * The OFFICIAL store badge artwork (WEB-INVITE-FALLBACK-1), stored locally in
 * `public/badges/` and never recoloured or restyled:
 * - Apple "Download on the App Store" (black, US-UK SVG) from Apple's
 *   marketing-tools badge generator. Alt text: "Download on the App Store".
 * - Google "Get it on Google Play" (generic English PNG) from Google's badge
 *   page. Alt text: "Get it on Google Play".
 * Each badge is a link only when its listing exists in `storeLinks.ts`.
 */

const BADGE_LINK =
  "inline-flex items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy";

export function AppStoreBadge() {
  if (!APP_STORE_URL) {
    return (
      <p
        data-testid="app-store-coming-soon"
        className="inline-flex min-h-12 items-center justify-center rounded-xl border border-dashed border-brand-navy/40 bg-card px-5 text-sm font-bold text-brand-navy"
      >
        Coming soon to the App Store
      </p>
    );
  }
  return (
    <a href={APP_STORE_URL} className={BADGE_LINK}>
      {/* Official static badge artwork: nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/badges/app-store-badge.svg"
        alt="Download on the App Store"
        width={144}
        height={48}
        className="h-12 w-auto"
      />
    </a>
  );
}

/** `null` while the Play listing has no URL: no button, never a dead link. */
export function GooglePlayBadge() {
  if (!PLAY_STORE_URL) return null;
  return (
    <a href={PLAY_STORE_URL} className={BADGE_LINK}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/badges/google-play-badge.png"
        alt="Get it on Google Play"
        width={646}
        height={250}
        className="h-[62px] w-auto"
      />
    </a>
  );
}
