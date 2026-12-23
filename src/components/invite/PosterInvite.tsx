"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, Flag, Search, Smartphone } from "lucide-react";
import { formatShortRange } from "@/lib/competitionDates";
import {
  buildAppInviteUrl,
  buildInviteUrl,
  normalizeInviteCodeInput,
  type InvitePreviewAvailable,
} from "@/lib/invites";
import { usePlatform, type Platform } from "@/lib/platform";
import type { ShopRoundInfo } from "@/lib/shopLinks";
import { isTeamJoinsClosed, readInviteTeams } from "@/lib/teamJoin";
import { InviteTeamNote } from "@/components/teams/TeamJoin";
import { APP_STORE_URL, PLAY_STORE_URL, storeAvailabilityCopy } from "@/lib/storeLinks";
import { AppStoreBadge, GooglePlayBadge } from "./StoreBadges";
import { InviteQrCode } from "./InviteQrCode";
import { InviteWordmark, NAVY_FOCUS } from "./InvitePageShell";
import { InviteShopCard, ShopTile } from "./InviteShopCard";

/**
 * WEB-INVITE-FALLBACK-1: the signed-out view a poster QR lands on when the
 * ileadit app is NOT installed (installed phones open the app directly via
 * Universal Links / App Links and never see this). Layout, sizes and colours
 * come from the approved mock-up b_m1JIAn02qQX; the navy page itself is
 * `app/invite/[code]/layout.tsx`.
 *
 * - phone: shop card, ONE store badge for the visitor's own store, "Already
 *   have ileadit? Open it", the three steps, the scan-any-day note;
 * - iPhone only: the invite-code panel with Copy code (an iPhone cannot pass
 *   the code through the App Store, so the visitor carries it);
 * - desktop: the same content plus the QR of the same link and both badges;
 * - rounds over: `FinishedShop`.
 */

/** "The Bean Counter · Round 2 of 3, 11 Jan to 17 Jan" */
export function ShopRoundLine({ shop }: { shop: ShopRoundInfo }) {
  const dates = formatShortRange(shop.startDay, shop.endDay);
  return (
    <p data-testid="shop-round-line" className="text-sm font-bold text-muted-foreground [overflow-wrap:anywhere]">
      {shop.shopName} · Round {shop.roundNumber} of {shop.roundCount}
      {dates ? `, ${dates}` : ""}
    </p>
  );
}

/** The quiet iPhone-only panel: the code, large, with Copy code beside it. */
export function CopyCodePanel({ code, shop }: { code: string; shop: boolean }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const plainCode = normalizeInviteCodeInput(code);

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(plainCode);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <section
      aria-label="Your invite code"
      className="relative rounded-2xl border-2 border-dashed border-white/40 bg-white/5 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 min-[380px]:gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-white/80">Your invite code</p>
          <p
            data-testid="invite-code"
            className={`select-all font-extrabold leading-none text-brand-gold ${
              // Eight characters need a smaller size to sit beside the button.
              plainCode.length > 6 ? "text-[26px] tracking-[0.08em]" : "text-[34px] tracking-[0.18em]"
            }`}
          >
            {plainCode}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={`flex min-h-12 min-w-[116px] max-w-max grow basis-[116px] items-center justify-center gap-2 rounded-[14px] border-2 border-white/70 px-4 text-[15px] font-bold text-white transition-colors hover:bg-white/10 ${NAVY_FOCUS}`}
        >
          {copyState === "copied" ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          {copyState === "copied" ? "Copied" : "Copy code"}
        </button>
      </div>
      {/* Read out for everyone; only a failure also needs visible words here. */}
      <p role="status" className={copyState === "failed" ? "mt-2 text-sm font-bold text-white" : "sr-only"}>
        {copyState === "copied"
          ? "Copied"
          : copyState === "failed"
            ? "Couldn't copy. Select the code instead."
            : ""}
      </p>
      <p className="mt-3 text-pretty text-sm leading-relaxed text-white/90">
        After you sign up, tap <strong className="font-bold text-white">Join with a code</strong> and
        paste it, or just {shop ? "scan the poster" : "open this link"} again.
      </p>
    </section>
  );
}

/** A phone sees its own store only. A computer (finished screen) sees both.
 * No `inviteCode` on the finished screen: there is no round left to join. */
function PlatformStoreArea({ platform, inviteCode }: { platform: Platform; inviteCode?: string }) {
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
        <GooglePlayBadge inviteCode={inviteCode} />
      </div>
    ) : (
      <AvailabilityNote />
    );
  }
  return PLAY_STORE_URL || APP_STORE_URL ? (
    <div className="flex flex-col items-center gap-3">
      <AppStoreBadge />
      <GooglePlayBadge inviteCode={inviteCode} />
    </div>
  ) : (
    <AvailabilityNote />
  );
}

/** No listing for this visitor's store yet: say so in words, never a dead button. */
function AvailabilityNote() {
  return <p className="text-center text-sm font-semibold">{storeAvailabilityCopy(PLAY_STORE_URL, APP_STORE_URL)}</p>;
}

/** Opens the app on the round's real 8-character invite, never the shop code. */
function OpenAppLink({ code, className }: { code: string; className?: string }) {
  return (
    <a
      href={buildAppInviteUrl(code)}
      className={`flex min-h-11 items-center text-[15px] font-semibold text-white underline decoration-brand-gold decoration-2 underline-offset-4 ${NAVY_FOCUS} ${className ?? ""}`}
    >
      Already have ileadit? Open it
    </a>
  );
}

function StepsStrip({ shop }: { shop: boolean }) {
  const steps = [
    "Get the app",
    "Sign up (16+)",
    shop ? "You're in this week's round" : "You're in the competition",
  ];
  return (
    <ol role="list" aria-label="How it works" className="flex items-stretch gap-1">
      {steps.map((label, index) => (
        <li key={label} className="flex flex-1 items-center gap-1">
          <div className="flex h-full flex-1 flex-col items-center gap-2 rounded-2xl bg-white/10 px-2 py-3 text-center">
            <span className="flex size-8 items-center justify-center rounded-full bg-brand-gold text-base font-extrabold text-brand-navy">
              {index + 1}
            </span>
            <span className="text-balance text-[13px] font-bold leading-tight text-white">{label}</span>
          </div>
          {index < steps.length - 1 ? (
            <ArrowRight className="size-4 shrink-0 text-brand-gold" aria-hidden="true" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function ScanNote({
  shop,
  teams,
  className,
}: {
  shop: boolean;
  /** A team can only be joined up to day 1, so "any day" is wrong until then. */
  teams: boolean;
  className: string;
}) {
  return (
    <p className={`text-pretty leading-relaxed text-white/90 ${className}`}>
      {teams
        ? "Join before the end of day 1. After that, teams lock."
        : shop
          ? "Scan the poster any day and you join this week's round. Days before you join score 0."
          : "You can join on any day. Days before you join score 0."}
    </p>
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
  // The poster's own link is the shop code; the QR must encode that same URL.
  const publicCode = shop ? shop.code : code;
  const teams = readInviteTeams(preview);

  if (platform === "desktop") {
    return <DesktopInvite code={code} preview={preview} shop={shop} publicCode={publicCode} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-5 px-5 pb-8 pt-6 text-white">
      <header className="flex items-center justify-between text-left">
        <InviteWordmark />
        <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold">You&apos;re invited</span>
      </header>

      <InviteShopCard preview={preview} shop={shop} />
      <InviteTeamNote preview={preview} />

      <div className="flex flex-col gap-3">
        <PlatformStoreArea platform={platform} inviteCode={publicCode} />
        <OpenAppLink code={code} className="justify-center" />
      </div>

      <StepsStrip shop={Boolean(shop)} />

      {platform === "ios" ? <CopyCodePanel code={publicCode} shop={Boolean(shop)} /> : null}

      <ScanNote shop={Boolean(shop)} teams={teams !== null} className="text-center text-sm" />
    </div>
  );
}

/** A computer: the same invite, plus a QR of the same link and both badges. */
function DesktopInvite({
  code,
  preview,
  shop,
  publicCode,
}: {
  code: string;
  preview: InvitePreviewAvailable;
  shop?: ShopRoundInfo;
  /** The code in the page's own URL: what the QR and the Play link carry. */
  publicCode: string;
}) {
  const shareUrl = buildInviteUrl(publicCode);
  const teams = readInviteTeams(preview);
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-5 py-8 sm:px-10 xl:px-16">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <InviteWordmark />
        <OpenAppLink code={code} />
      </header>

      <div className="grid flex-1 grid-cols-1 items-center gap-10 py-8 lg:grid-cols-2 lg:gap-16 lg:py-0">
        <div className="flex flex-col gap-6">
          <p className="text-sm font-extrabold uppercase tracking-widest text-brand-gold">
            You&apos;re invited to play
          </p>
          <div className="max-w-[440px]">
            <InviteShopCard preview={preview} shop={shop} />
          </div>
          {teams !== null || isTeamJoinsClosed(preview) ? (
            <div className="max-w-[440px]">
              <InviteTeamNote preview={preview} />
            </div>
          ) : null}
          <div className="max-w-[520px]">
            <StepsStrip shop={Boolean(shop)} />
          </div>
          <ScanNote shop={Boolean(shop)} teams={teams !== null} className="max-w-[460px] text-[15px]" />
        </div>

        <section
          aria-label="Scan to play"
          className="flex flex-col items-center gap-6 rounded-[32px] bg-white p-6 text-brand-navy shadow-[0_8px_0_0_rgba(0,0,0,0.25)] sm:p-10"
        >
          <h2 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
            <Smartphone className="size-6 text-brand-coral" aria-hidden="true" />
            Scan with your phone
          </h2>
          <div className="rounded-3xl border-4 border-brand-navy p-4">
            <InviteQrCode
              value={shareUrl}
              size={212}
              label={`QR code for ${shareUrl}`}
              darkColor="#192f5f"
              className=""
            />
          </div>
          <p className="break-all text-center text-sm font-semibold text-brand-navy/80">
            {shareUrl.replace("https://", "")}
          </p>
          {PLAY_STORE_URL || APP_STORE_URL ? (
            <div className="grid w-full grid-cols-1 items-center justify-items-center gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <AppStoreBadge size="md" />
              <GooglePlayBadge size="md" inviteCode={publicCode} />
            </div>
          ) : (
            <AvailabilityNote />
          )}
        </section>
      </div>
    </div>
  );
}

/**
 * The shop's rounds are all over: say so, and still offer the game. The engine
 * answers `shop-finished` without naming the shop, hence the nullable props.
 */
export function FinishedShop({
  shopName,
  roundCount,
}: {
  shopName: string | null;
  roundCount: number | null;
}) {
  const platform = usePlatform();
  const at = shopName ? ` at ${shopName}` : "";
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-6 px-5 pb-8 pt-6">
      <header>
        <InviteWordmark />
      </header>

      <section className="rounded-[28px] bg-white p-6 text-center text-brand-navy shadow-[0_6px_0_0_rgba(0,0,0,0.25)]">
        <div className="mx-auto flex w-fit items-center gap-3">
          <ShopTile muted />
          <Flag className="size-8 text-brand-coral" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-balance text-[28px] font-extrabold leading-tight tracking-tight">
          This shop&apos;s rounds have finished
        </h1>
        <p className="mt-2 text-pretty text-[15px] font-medium leading-relaxed text-brand-navy/80 [overflow-wrap:anywhere]">
          {roundCount && roundCount > 1 ? `All ${roundCount} rounds${at} are done.` : `The rounds${at} are done.`}{" "}
          Thanks for stopping by, there&apos;s plenty more to play.
        </p>
      </section>

      <div className="flex flex-col gap-3">
        <h2 className="text-sm font-bold uppercase tracking-widest text-brand-gold">Play anyway</h2>
        <PlatformStoreArea platform={platform} />
        <Link
          href="/"
          className={`flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-white/70 px-5 text-base font-bold text-white transition-colors hover:bg-white/10 ${NAVY_FOCUS}`}
        >
          <Search className="size-5" aria-hidden="true" />
          Look for other competitions
        </Link>
      </div>

      <p className="mt-auto text-pretty text-center text-sm text-white/90">
        Download the game to find rounds near you, every Monday.
      </p>
    </div>
  );
}
