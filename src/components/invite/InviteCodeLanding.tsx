"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { useUser } from "@/context/AuthContext";
import { LogoMark } from "@/components/brand/Logo";
import { CompetitionStatusChip } from "@/components/status/CompetitionStatusChip";
import { useOwnMembership } from "@/lib/competitionDetail";
import { formatShortRange } from "@/lib/competitionDates";
import {
  previewInvite,
  acceptInvite,
  acceptInviteFailureMessage,
  buildAppInviteUrl,
  buildInviteUrl,
  formatInviteCodeSpaced,
  normalizeInviteCodeInput,
  type InvitePreviewAvailable,
} from "@/lib/invites";
import { findJoinedTeam, isTeamJoinsClosed, readInviteTeams, type JoinableTeam } from "@/lib/teamJoin";
import { StoreButtons } from "@/components/StoreButtons";
import { TeamJoin, TeamsLockedNotice, type JoinTeam } from "@/components/teams/TeamJoin";
import { PosterSignedOut, ShopRoundLine } from "./PosterInvite";
import type { ShopRoundInfo } from "@/lib/shopLinks";
import { APP_STORE_URL, PLAY_STORE_URL, storeAvailabilityCopy } from "@/lib/storeLinks";
import { InviteQrCode } from "./InviteQrCode";
import { InviteCard } from "./InvitePageShell";
import {
  CTA_CLASSES,
  GenericErrorInvite,
  SECONDARY_CTA_CLASSES,
  UnavailableInvite,
} from "./InviteStates";

/**
 * `/invite/[code]` — the NEW 8-character invite-code path (WEB-INV-1).
 * Renders for any `code` that `isEightCharacterInviteCode` (`src/lib/
 * invites.ts`) accepts; the route (`src/app/invite/[code]/page.tsx`) falls
 * back to the existing `InviteLanding.tsx` for legacy 20-character
 * competition-ID links, which this component does not touch or replace.
 *
 * Unlike `InviteLanding.tsx`, `previewInvite` is called UNAUTHENTICATED —
 * before this component even knows whether the visitor is signed in — so
 * the competition name/dates/status/code/QR are visible to a signed-out
 * visitor immediately (per the INV-1 contract), and a `permission-denied`
 * from `useCompetitionDetail`-style reads is not a possible outcome here at
 * all: `previewInvite` deliberately returns a UNIFORM `{available:false}`
 * result (never a distinct error) for every "this code doesn't lead
 * anywhere good" case (revoked, expired, exhausted, unknown code, or a
 * finalising/finished competition) — see `invites.ts`'s own header comment.
 * This page therefore has exactly one "can't show this" state, on purpose.
 *
 * Membership (once signed in) is still checked via the existing
 * `useOwnMembership` hook (`competitionDetail.ts`) against the REAL
 * `competitionId` the preview resolves to — invite codes don't carry their
 * own separate membership concept, they just point at a normal competition.
 */
interface InviteCodeLandingProps {
  code: string;
  /** Set when the visitor came in through a shop poster link (`/invite/BEAN26`). */
  shop?: ShopRoundInfo;
  /** A preview the caller already fetched (the shop-code lookup): skips the second call. */
  initialPreview?: InvitePreviewAvailable;
  /** Shop links only: a FAILED lookup offers "Try again" instead of the uniform card. */
  onRetry?: () => void;
}

/**
 * Keyed by the link: moving to another invite starts from "loading" with
 * nothing (preview, join result, copied note) left over from the last one.
 */
export function InviteCodeLanding(props: InviteCodeLandingProps) {
  const key = `${normalizeInviteCodeInput(props.code)}|${props.shop?.code ?? ""}`;
  return <InviteCodeContent key={key} {...props} />;
}

function InviteCodeContent({ code, shop, initialPreview, onRetry }: InviteCodeLandingProps) {
  const previewState = usePreviewInvite(code, initialPreview);
  const { status: authStatus } = useUser();

  if (previewState.status === "loading") {
    return (
      <InviteCard>
        <InviteSkeleton />
      </InviteCard>
    );
  }

  if (previewState.status !== "available") {
    return (
      <InviteCard>
        {previewState.status === "failed" && onRetry ? (
          <GenericErrorInvite onRetry={onRetry} />
        ) : (
          <UnavailableInvite />
        )}
      </InviteCard>
    );
  }

  if (authStatus === "loading") {
    return (
      <InviteCard>
        <InviteSkeleton />
      </InviteCard>
    );
  }

  if (authStatus === "signed-out") {
    return <PosterSignedOut code={code} preview={previewState.result} shop={shop} />;
  }

  return (
    <InviteCard>
      {shop ? (
        <div className="mx-auto max-w-lg px-5 pt-8 text-center sm:px-6">
          <ShopRoundLine shop={shop} />
        </div>
      ) : null}
      <SignedInInviteCode code={code} preview={previewState.result} />
    </InviteCard>
  );
}

/* ------------------------------------------------------------------ *
 * previewInvite, wrapped as a small local hook — mirrors the discriminated-
 * union discipline every other data-fetching hook in this codebase uses
 * (`useCompetitionDetail`, `useCreatedCompetitions`, …). A real FAILURE
 * (network, malformed input) is kept apart from a legitimate
 * `{available:false}` RESULT: only the failure is logged, and a caller that
 * passes `onRetry` shows it as an error. Without `onRetry` both read as the
 * ONE uniform "isn't available" card (BUILD item 1).
 * ------------------------------------------------------------------ */

type PreviewState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "failed" }
  | { status: "available"; result: InvitePreviewAvailable };

function usePreviewInvite(code: string, initial?: InvitePreviewAvailable): PreviewState {
  const [fetched, setState] = useState<PreviewState>({ status: "loading" });

  useEffect(() => {
    if (initial) return;
    let cancelled = false;

    previewInvite(code)
      .then((outcome) => {
        if (cancelled) return;
        if (outcome.status === "failure") {
          console.error("[InviteCodeLanding] previewInvite failed", outcome.failure);
          setState({ status: "failed" });
          return;
        }
        if (!outcome.result.available) {
          setState({ status: "unavailable" });
          return;
        }
        setState({ status: "available", result: outcome.result });
      })
      .catch((error: unknown) => {
        // previewInvite() itself never rejects (it catches internally and
        // resolves to a failure outcome) — kept as a defensive fallback in
        // case that contract is ever violated, rather than an assumption.
        if (cancelled) return;
        console.error("[InviteCodeLanding] previewInvite threw unexpectedly", error);
        setState({ status: "failed" });
      });

    return () => {
      cancelled = true;
    };
  }, [code, initial]);

  // Read straight from the prop, never copied into state, so it cannot go stale.
  return initial ? { status: "available", result: initial } : fetched;
}

/* ------------------------------------------------------------------ *
 * Shared shell
 * ------------------------------------------------------------------ */

function InviteSkeleton() {
  return (
    <div className="mx-auto max-w-lg px-5 py-12 text-center sm:px-6" role="status" aria-live="polite">
      <div className="mx-auto h-10 w-10 animate-pulse rounded-full bg-muted" />
      <div className="mx-auto mt-4 h-7 w-56 animate-pulse rounded-full bg-muted" />
      <div className="mx-auto mt-3 h-4 w-72 animate-pulse rounded-full bg-muted" />
      <span className="sr-only">Loading this invite…</span>
    </div>
  );
}

/**
 * JOIN-CODE-W: new players join in the app, where the age confirmation and
 * home town are collected. This is a plain `<a>` to the app's own scheme
 * (`ileadit://invite/{CODE}`, 8-character code only). We deliberately do NOT
 * try to detect whether the app is installed: if it is not, the link does
 * nothing (or the browser shows an error), which is why the steps sit right
 * next to this button on the signed-out page.
 */
function OpenInAppButton({ code, primary }: { code: string; primary: boolean }) {
  return (
    <a href={buildAppInviteUrl(code)} className={primary ? CTA_CLASSES : SECONDARY_CTA_CLASSES}>
      Open in the ileadit app
    </a>
  );
}

/** The code, big and grouped (`ABCD EFGH`), with a button that copies the plain 8 characters. */
function InviteCodeBlock({ code }: { code: string }) {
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
    <div className="w-full rounded-3xl border border-border bg-card p-5">
      <p className="text-xs font-bold uppercase tracking-wide text-coral-text">Invite code</p>
      <p
        data-testid="invite-code"
        className="mt-1 font-mono text-4xl font-extrabold tracking-[0.15em] text-foreground"
      >
        {formatInviteCodeSpaced(code)}
      </p>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="mt-3 inline-flex h-11 items-center gap-2 rounded-full border border-brand-navy/30 px-5 text-sm font-bold text-brand-navy transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
      >
        {copyState === "copied" ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        Copy code
      </button>
      <p role="status" className="mt-2 min-h-5 text-sm text-muted-foreground">
        {copyState === "copied"
          ? "Copied"
          : copyState === "failed"
            ? "Couldn't copy. Select the code instead."
            : ""}
      </p>
    </div>
  );
}

/**
 * Store buttons and wording come from `src/lib/storeLinks.ts`; no button for
 * a store that has no listing yet.
 */
function GetTheAppBlock() {
  return (
    <div className="mt-8 rounded-3xl border border-dashed border-border bg-muted/40 p-5 text-left">
      <p className="text-xs font-bold uppercase tracking-wide text-coral-text">Get the app</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Free to download. {storeAvailabilityCopy(PLAY_STORE_URL, APP_STORE_URL)} Walking is the
        whole game, and nobody but you ever sees your step count.
      </p>
      <StoreButtons className="mt-3" />
    </div>
  );
}

/**
 * The card every "available" state shares: competition name/status/dates/
 * "Day N of X" (while active)/player count, the code shown large, and a QR
 * of the invite URL for a desktop visitor to scan onto their phone — all
 * BUILD item 1 requirements that don't vary by auth/membership state.
 * `children` carries the ONE thing that does vary (the CTA).
 */
function InvitePreviewCard({
  preview,
  code,
  children,
  live,
  codeInPanel,
  hideGetApp,
}: {
  preview: InvitePreviewAvailable;
  code: string;
  children: React.ReactNode;
  live?: boolean;
  /** The CTA area already shows the code (with its copy button): don't repeat it below. */
  codeInPanel?: boolean;
  /** The CTA area already carries the store links: skip the "Get the app" block. */
  hideGetApp?: boolean;
}) {
  const url = buildInviteUrl(code);
  const displayCode = formatInviteCodeSpaced(code);
  const dates = formatShortRange(preview.startDate, preview.endDate, " – ");

  return (
    <div
      className="mx-auto max-w-lg px-5 py-10 text-center [overflow-wrap:anywhere] sm:px-6"
      role={live ? "status" : undefined}
      aria-live={live ? "polite" : undefined}
    >
      <LogoMark className="mx-auto h-10 w-10" />
      <div className="mt-4 flex justify-center">
        <CompetitionStatusChip status={preview.status} startDate={preview.startDate} />
      </div>
      <h1 className="mt-4 text-2xl font-extrabold text-foreground">
        {preview.competitionName ?? "You've been invited to play"}
      </h1>
      {preview.description ? (
        <p className="mt-2 text-sm text-muted-foreground">{preview.description}</p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {dates ? <span>{dates}</span> : null}
        {preview.status === "active" && preview.dayNumber !== null ? (
          <span>
            Day {preview.dayNumber}
            {preview.durationDays ? ` of ${preview.durationDays}` : ""}
          </span>
        ) : null}
        {preview.playerCount !== null ? (
          <span>
            {preview.playerCount} {preview.playerCount === 1 ? "player" : "players"} joined
          </span>
        ) : null}
      </div>

      <div className="mt-6 flex flex-col items-center gap-2">{children}</div>

      <div className="mt-8 rounded-3xl border border-border bg-card p-5">
        {codeInPanel ? null : (
          <>
            <p className="text-xs font-bold uppercase tracking-wide text-coral-text">Invite code</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-[0.2em] text-foreground">
              {displayCode}
            </p>
          </>
        )}
        <p className={`${codeInPanel ? "" : "mt-3 "}text-xs text-muted-foreground`}>
          On a computer? Scan this with your phone&apos;s camera to open the invite there instead.
        </p>
        <div className="mt-3 flex justify-center">
          <InviteQrCode value={url} size={160} label={`QR code for invite ${displayCode}`} />
        </div>
      </div>

      {hideGetApp ? null : <GetTheAppBlock />}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * States
 * ------------------------------------------------------------------ */

function SignedInInviteCode({
  code,
  preview,
}: {
  code: string;
  preview: InvitePreviewAvailable;
}) {
  const { user } = useUser();
  if (!user) return null; // Unreachable: caller only renders this once authStatus is "signed-in".
  return (
    <SignedInInviteCodeContent
      key={`${user.uid}|${preview.competitionId}`}
      code={code}
      preview={preview}
      uid={user.uid}
    />
  );
}

function SignedInInviteCodeContent({
  code,
  preview,
  uid,
}: {
  code: string;
  preview: InvitePreviewAvailable;
  uid: string;
}) {
  const membershipState = useOwnMembership(uid, preview.competitionId);

  if (membershipState.status === "checking") {
    return <InviteSkeleton />;
  }

  if (membershipState.status === "error") {
    return <GenericErrorInvite />;
  }

  if (membershipState.status === "member") {
    return (
      <InvitePreviewCard preview={preview} code={code}>
        <p className="text-sm text-muted-foreground">
          You&apos;re already a player in {preview.competitionName ?? "this competition"} — head
          there to check the leaderboard.
        </p>
        <Link href={`/competitions/${preview.competitionId}`} className={CTA_CLASSES}>
          View competition
        </Link>
      </InvitePreviewCard>
    );
  }

  return <JoinInviteCode code={code} preview={preview} />;
}

/**
 * BUILD item 1's join flow. Paul's INV-1 decision: unlike a public-list join
 * (day-one-only, JOIN-1), an invite-joined competition can be joined ANY
 * day while `active` — `acceptInvite` enforces this server-side (capped
 * optionally by the invite's own `expiresAt`), so this component never
 * re-derives a day-one check the way `InviteLanding.tsx`/`CompetitionDetail
 * .tsx` do for the legacy/public path. The "mid-competition join" note
 * ("days before joining count as 0") is shown for every active-status
 * invite join, not just a late one — it's true and worth saying even on the
 * competition's first day, and it's the plainest way to satisfy BUILD item
 * 1's explicit copy requirement without a second, easy-to-get-wrong
 * "is this actually late" check duplicating server logic.
 */
function JoinInviteCode({
  code,
  preview,
}: {
  code: string;
  preview: InvitePreviewAvailable;
}) {
  const [pending, setPending] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dayNumber, setDayNumber] = useState<number | null>(preview.dayNumber);
  const [ageRefused, setAgeRefused] = useState(false);
  const [joinedTeam, setJoinedTeam] = useState<JoinableTeam | null>(null);

  const inviteTeams = readInviteTeams(preview);
  // Null once teams lock: a late joiner plays alone and has missed days. Anyone
  // still able to join a team is in time for day 1, so has missed none.
  const showMidCompetitionNote =
    inviteTeams === null && preview.status === "active" && preview.dayNumber !== null;

  if (joined) {
    return (
      <InvitePreviewCard preview={preview} code={code} live>
        <p className="text-sm text-muted-foreground">
          Welcome to {preview.competitionName ?? "the competition"} — good luck out there.
        </p>
        {joinedTeam ? (
          <p className="text-base font-bold text-foreground [overflow-wrap:anywhere]">
            You&apos;re on {joinedTeam.name}.
          </p>
        ) : null}
        {showMidCompetitionNote ? (
          <p className="rounded-2xl bg-muted p-3 text-sm text-muted-foreground">
            You joined on day {dayNumber} — the days before you joined count as 0, same as
            everyone who joins mid-competition.
          </p>
        ) : null}
        <Link href={`/competitions/${preview.competitionId}`} className={CTA_CLASSES}>
          View competition
        </Link>
      </InvitePreviewCard>
    );
  }

  async function handleJoin() {
    setPending(true);
    setError(null);
    setAgeRefused(false);
    const outcome = await acceptInvite(code);
    setPending(false);
    if (outcome.status === "success") {
      setDayNumber(outcome.result.dayNumber);
      setJoined(true);
    } else {
      setAgeRefused(outcome.failure.kind === "age-not-confirmed");
      setError(acceptInviteFailureMessage(outcome.failure, formatInviteCodeSpaced(code)));
    }
  }

  const handleTeamJoin: JoinTeam = async (team) => {
    setAgeRefused(false);
    // An invite for one team already carries it, so only a choice is sent.
    const chosenId = inviteTeams?.kind === "pick" ? team?.id : undefined;
    const outcome = await acceptInvite(code, chosenId);
    if (outcome.status === "success") {
      setJoinedTeam(findJoinedTeam(inviteTeams?.teams ?? [], outcome.result.teamId, team));
      setJoined(true);
      return null;
    }
    const { failure } = outcome;
    setAgeRefused(failure.kind === "age-not-confirmed");
    return {
      reason: failure.kind === "join-refused" ? failure.failure.reason : null,
      message: acceptInviteFailureMessage(failure, formatInviteCodeSpaced(code)),
    };
  };

  return (
    <InvitePreviewCard preview={preview} code={code} codeInPanel>
      {showMidCompetitionNote ? (
        <p className="rounded-2xl bg-muted p-3 text-sm text-muted-foreground">
          You&apos;re joining on day {preview.dayNumber} — earlier days count as 0, so your target
          starts fresh from today.
        </p>
      ) : null}
      {isTeamJoinsClosed(preview) ? <TeamsLockedNotice /> : null}
      {inviteTeams ? (
        <TeamJoin teams={inviteTeams} onJoin={handleTeamJoin} />
      ) : (
        <button
          type="button"
          onClick={() => void handleJoin()}
          disabled={pending}
          className={ageRefused ? SECONDARY_CTA_CLASSES : CTA_CLASSES}
        >
          {pending ? "Joining…" : "Join competition"}
        </button>
      )}
      {error ? (
        <p className="text-sm text-coral-text" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4 w-full">
        <InviteCodeBlock code={code} />
      </div>
      <div className="mt-2 flex w-full justify-center">
        <OpenInAppButton code={code} primary={ageRefused} />
      </div>
    </InvitePreviewCard>
  );
}
