"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, PartyPopper } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { CompetitionStatusChip } from "@/components/status/CompetitionStatusChip";
import { formatShortDate } from "@/lib/competitionDates";
import {
  buildAppInviteUrl,
  buildInviteUrl,
  normalizeInviteCodeInput,
  type InvitePreviewAvailable,
} from "@/lib/invites";
import { usePlatform, type Platform } from "@/lib/platform";
import type { ShopRoundInfo } from "@/lib/shopLinks";
import { APP_STORE_URL, PLAY_STORE_URL, storeAvailabilityCopy } from "@/lib/storeLinks";
import { AppStoreBadge, GooglePlayBadge } from "./StoreBadges";
import { InviteQrCode } from "./InviteQrCode";

/**
 * WEB-INVITE-FALLBACK-1: the signed-out view a poster QR lands on when the
 * ileadit app is NOT installed (installed phones open the app directly via
 * Universal Links / App Links and never see this). Built from the approved
 * brief `LACEY-invite-fallback-page-design-1`:
 *
 * - phone: shop + round line, ONE store button for the visitor's own store,
 *   a quiet "Already have ileadit? Open it" link, the three steps, the
 *   "scan any day" note;
 * - iPhone only: a quiet invite-code panel with Copy code (an iPhone cannot
 *   pass the code through the App Store, so the visitor carries it);
 * - desktop: the QR of the same link plus both badges;
 * - round finished: `FinishedShop`.
 */

const LINK_CLASSES =
  "font-bold text-brand-navy underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy";

/** "The Bean Counter · Round 2 of 3, 11 Jan to 17 Jan" */
export function ShopRoundLine({ shop }: { shop: ShopRoundInfo }) {
  return (
    <p data-testid="shop-round-line" className="text-sm font-bold text-muted-foreground">
      {shop.shopName} · Round {shop.roundNumber} of {shop.roundCount},{" "}
      {formatShortDate(shop.startDay) ?? "TBC"} to {formatShortDate(shop.endDay) ?? "TBC"}
    </p>
  );
}

/** The quiet iPhone-only panel: the code, large, with Copy code and an accessible "Copied". */
export function CopyCodePanel({ code, display }: { code: string; display: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(normalizeInviteCodeInput(code));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <section
      aria-labelledby="poster-code-heading"
      className="w-full rounded-2xl border border-border bg-muted/40 p-4"
    >
      <h2 id="poster-code-heading" className="text-xs font-bold uppercase tracking-wide text-coral-text">
        Your invite code
      </h2>
      <p
        data-testid="invite-code"
        className="mt-1 font-mono text-3xl font-extrabold tracking-[0.15em] text-foreground"
      >
        {display}
      </p>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="mt-2 inline-flex h-11 items-center gap-2 rounded-full border border-brand-navy/30 px-5 text-sm font-bold text-brand-navy transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
      >
        {copyState === "copied" ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        Copy code
      </button>
      <p role="status" className="mt-1 min-h-5 text-sm font-bold text-brand-navy">
        {copyState === "copied"
          ? "Copied"
          : copyState === "failed"
            ? "Couldn't copy. Select the code instead."
            : ""}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        After you sign up, tap <strong>Join with a code</strong> and paste it, or just scan the poster
        again.
      </p>
    </section>
  );
}

function PlatformStoreArea({ platform, shareUrl }: { platform: Platform; shareUrl: string }) {
  if (platform === "ios") {
    return (
      <div className="flex justify-center">
        <AppStoreBadge />
      </div>
    );
  }
  if (platform === "android") {
    return PLAY_STORE_URL ? (
      <div className="flex justify-center">
        <GooglePlayBadge />
      </div>
    ) : (
      <AvailabilityNote />
    );
  }
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-col items-center gap-2">
        <InviteQrCode value={shareUrl} size={176} label={`QR code for ${shareUrl}`} />
        <p className="max-w-xs text-sm text-muted-foreground">
          Scan this with your phone&apos;s camera to open the invite there.
        </p>
      </div>
      {PLAY_STORE_URL || APP_STORE_URL ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {APP_STORE_URL ? <AppStoreBadge /> : null}
          <GooglePlayBadge />
        </div>
      ) : (
        <AvailabilityNote />
      )}
    </div>
  );
}

/** No listing for this visitor's store yet: say so in words, never a dead button. */
function AvailabilityNote() {
  return <p className="text-sm text-muted-foreground">{storeAvailabilityCopy(PLAY_STORE_URL, APP_STORE_URL)}</p>;
}

function StepsStrip({ shop }: { shop: boolean }) {
  const steps = [
    "Get the app",
    "Sign up (16+)",
    shop ? "You're in this week's round" : "You're in the competition",
  ];
  return (
    <ol role="list" aria-label="How to join" className="grid grid-cols-3 gap-2 text-center">
      {steps.map((label, index) => (
        <li key={label} className="flex flex-col items-center gap-1.5">
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-full bg-brand-navy text-sm font-bold text-on-navy-foreground"
          >
            {index + 1}
          </span>
          <span className="text-sm font-bold leading-tight text-foreground">{label}</span>
        </li>
      ))}
    </ol>
  );
}

export function PosterSignedOut({
  code,
  preview,
  shop,
}: {
  /** The round's real 8-character invite code (what the app deep link carries). */
  code: string;
  preview: InvitePreviewAvailable;
  shop?: ShopRoundInfo;
}) {
  const platform = usePlatform();
  const isPhone = platform !== "desktop";
  // The poster's own link is the shop code; the QR must encode that same URL.
  const publicCode = shop ? shop.code : code;
  const shareUrl = buildInviteUrl(publicCode);
  const displayCode = normalizeInviteCodeInput(publicCode);
  const redirect = `/invite/${publicCode}`;

  return (
    <div className="mx-auto max-w-lg px-5 py-10 text-center sm:px-6">
      <LogoMark className="mx-auto h-12 w-12" />

      <div className="mt-4 space-y-2">
        {shop ? (
          <ShopRoundLine shop={shop} />
        ) : (
          <div className="flex justify-center">
            <CompetitionStatusChip status={preview.status} startDate={preview.startDate} />
          </div>
        )}
        <h1 className="text-2xl font-extrabold text-foreground">
          {preview.competitionName ?? "You've been invited to play"}
        </h1>
        {preview.description ? (
          <p data-testid="invite-prize" className="text-base font-bold text-brand-navy">
            {preview.description}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {shop ? null : (
            <span>
              {formatShortDate(preview.startDate) ?? "TBC"} – {formatShortDate(preview.endDate) ?? "TBC"}
            </span>
          )}
          {preview.playerCount !== null ? (
            <span data-testid="invite-player-count">
              {preview.playerCount} {preview.playerCount === 1 ? "player" : "players"} joined
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-6">
        <PlatformStoreArea platform={platform} shareUrl={shareUrl} />
      </div>

      {isPhone ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Already have ileadit?{" "}
          <a href={buildAppInviteUrl(code)} className={LINK_CLASSES}>
            Open it
          </a>
        </p>
      ) : null}

      <div className="mt-8 rounded-3xl border border-border bg-card p-5">
        <StepsStrip shop={Boolean(shop)} />
        <p className="mt-4 text-sm text-muted-foreground">
          {shop
            ? "Scan any day and you join this week's round. Days before you join score 0."
            : "You can join on any day. Days before you join score 0."}
        </p>
      </div>

      {platform === "ios" ? (
        <div className="mt-4">
          <CopyCodePanel code={displayCode} display={displayCode} />
        </div>
      ) : null}

      <p className="mt-6 text-sm text-muted-foreground">
        Already playing?{" "}
        <Link href={`/login?redirect=${encodeURIComponent(redirect)}`} className={LINK_CLASSES}>
          Sign in to join here.
        </Link>
      </p>
    </div>
  );
}

/** The shop's rounds are all over: say so, and still offer the game. */
export function FinishedShop({ shopName }: { shopName: string }) {
  return (
    <div className="mx-auto max-w-lg px-5 py-16 text-center sm:px-6">
      <LogoMark className="mx-auto h-12 w-12" />
      <PartyPopper className="mx-auto mt-4 size-8 text-brand-navy" aria-hidden="true" />
      <h1 className="mt-3 text-2xl font-extrabold text-foreground">
        {shopName}&apos;s ileadit rounds have finished. Thanks for playing!
      </h1>
      <p className="mt-2 text-base text-muted-foreground">
        You can still get the game and join other competitions.
      </p>
      <div className="mt-6 flex flex-col items-center gap-3">
        <Link
          href="/download"
          className="inline-flex h-12 w-full max-w-xs items-center justify-center rounded-full border border-[rgba(25,47,95,0.15)] bg-brand-gold px-6 text-base font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
        >
          Get the game anyway
        </Link>
        <Link
          href="/"
          className="inline-flex h-12 w-full max-w-xs items-center justify-center rounded-full border border-brand-navy/30 bg-card px-6 text-base font-bold text-brand-navy transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
        >
          Look for other competitions
        </Link>
      </div>
    </div>
  );
}
