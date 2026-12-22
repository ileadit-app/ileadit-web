import { Clock } from "lucide-react";
import { playStoreInviteUrl } from "@/lib/invites";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/storeLinks";

/**
 * The OFFICIAL store badge artwork (WEB-INVITE-FALLBACK-1), stored locally in
 * `public/badges/` and never recoloured, cropped or restyled:
 * - Apple "Download on the App Store" (black, US-UK SVG) from Apple's
 *   marketing-tools badge generator. Alt text: "Download on the App Store".
 * - Google "Get it on Google Play" (generic English PNG) from Google's badge
 *   page. Alt text: "Get it on Google Play".
 * Each badge is a link only when its listing exists in `storeLinks.ts`.
 *
 * Heights are the mock-up's plate heights: 68px on a phone (`lg`), 56px in
 * the desktop card (`md`).
 */
export type BadgeSize = "lg" | "md";

const BADGE_LINK =
  "relative inline-flex shrink-0 rounded-xl transition-transform active:scale-[0.98] focus-visible:outline-4 focus-visible:outline-offset-2";
/** Gold on the navy phone page, navy on the white desktop card. */
const FOCUS: Record<BadgeSize, string> = {
  lg: "focus-visible:outline-brand-gold",
  md: "focus-visible:outline-brand-navy",
};

export function AppStoreBadge({ size = "lg" }: { size?: BadgeSize }) {
  if (!APP_STORE_URL) return <AppStoreComingSoon size={size} />;
  return (
    <a href={APP_STORE_URL} className={`${BADGE_LINK} ${FOCUS[size]}`}>
      {/* Official static badge artwork: nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/badges/app-store-badge.svg"
        alt="Download on the App Store"
        width={size === "lg" ? 203 : 168}
        height={size === "lg" ? 68 : 56}
        className={`${size === "lg" ? "h-[68px]" : "h-14"} w-auto max-w-none`}
      />
    </a>
  );
}

/**
 * Until Apple approves the listing: the mock-up's black plate in the badge's
 * place, but plain text with a clock. Not a link, not a button, and not
 * Apple's artwork.
 */
function AppStoreComingSoon({ size }: { size: BadgeSize }) {
  return (
    <div
      data-testid="app-store-coming-soon"
      className={`flex w-full items-center gap-3 rounded-2xl border border-white/70 bg-black text-left text-white ${
        size === "lg" ? "min-h-[68px] px-5 shadow-[0_4px_0_0_rgba(0,0,0,0.35)]" : "min-h-14 px-4"
      }`}
    >
      <Clock className={`${size === "lg" ? "size-8" : "size-7"} shrink-0`} aria-hidden="true" />
      <p className="leading-tight">
        <span className="block text-[13px] font-medium">Coming soon to the </span>
        <span className={`block font-bold tracking-tight ${size === "lg" ? "text-2xl" : "text-xl"}`}>
          App Store
        </span>
      </p>
    </div>
  );
}

/**
 * `null` while the Play listing has no URL: no button, never a dead link.
 *
 * Google's PNG (646x250) carries 41px of transparent padding on every side.
 * The link box is the visible badge, and the untouched image hangs over it by
 * that padding, so both stores' badges show at the same height.
 *
 * `inviteCode` (the code in the page's URL) rides along as the Play install
 * referrer. Leave it out where there is no invite left to join.
 */
export function GooglePlayBadge({ size = "lg", inviteCode }: { size?: BadgeSize; inviteCode?: string }) {
  if (!PLAY_STORE_URL) return null;
  return (
    <a
      href={inviteCode ? playStoreInviteUrl(PLAY_STORE_URL, inviteCode) : PLAY_STORE_URL}
      className={`${BADGE_LINK} ${FOCUS[size]} ${size === "lg" ? "h-[68px] w-[228px]" : "h-14 w-[188px]"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/badges/google-play-badge.png"
        alt="Get it on Google Play"
        width={646}
        height={250}
        className={`absolute max-w-none ${
          size === "lg" ? "-left-[16.6px] -top-[16.6px] h-[101.2px]" : "-left-[13.7px] -top-[13.7px] h-[83.3px]"
        } w-auto`}
      />
    </a>
  );
}
