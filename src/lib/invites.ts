import { httpsCallable } from "firebase/functions";
import type { FunctionsError } from "firebase/functions";
import { parseDayRange } from "./competitionDates";
import { getFunctionsClient } from "./functions";
import type { CompetitionStatus } from "./competitionDetail";
import type { ShopRoundInfo } from "./shopLinks";
import {
  readCapacityReason,
  readTeamJoinReason,
  toCompetitionMembershipFailure,
  competitionMembershipFailureMessage,
  type CompetitionMembershipFailure,
} from "./competitionMembershipErrors";

/**
 * Wraps ALL FIVE invite callables (`createInvite`, `previewInvite`,
 * `acceptInvite`, `listInvites`, `revokeInvite`) in one module, deliberately
 * breaking this repo's usual one-callable-per-file convention
 * (`joinCompetition.ts`, `leaveCompetition.ts`, `ensureAccount.ts`, …). They
 * share one Firestore document shape (`invites/{CODE}`) and one code-format
 * contract, and are being built as one ticket (WEB-INV-1) against one engine
 * ticket (INV-1, Ivor) — five near-empty files would just fragment a single
 * cohesive contract. If a future ticket meaningfully diverges one of these
 * (e.g. `acceptInvite` growing enough bespoke logic to be its own concern),
 * splitting it back out then is fine — this is a deliberate choice for now,
 * not an accident.
 *
 * **NONE of Ivor's five callables are deployed or merged anywhere readable
 * as of 2026-09-21.** This module is written entirely against the INV-1
 * ticket's documented contract (exact callable names, request/response
 * shapes, and status derivation rules), NOT against callable source — same
 * undeployed-callable discipline as `createCompetition.ts`/
 * `createCompetitionErrors.ts`: no invented closed enum of failure reasons,
 * `code`/raw `reason` kept as separate fields, and an explicit,
 * documented wire-format assumption for every `Timestamp`-typed field
 * crossing the callable boundary (Callable Functions carry plain JSON —
 * a client `Timestamp` never survives that wire unmodified). **Assumption:
 * `expiresAt`/`createdAt` are ISO-8601 strings on the wire**, both directions
 * — re-verify against Ivor's real callable source the moment it's readable,
 * and fix in this one place if wrong.
 *
 * NEVER call `httpsCallable(getFunctionsClient(), "createInvite" | ...)`
 * from a component directly — go through the functions in this file.
 */

/* ------------------------------------------------------------------ *
 * Code format — 8 chars from Crockford-ish alphabet (no 0/1/I/L/O),
 * displayed as `XXXX-XXXX`. The web portal never GENERATES a code (only
 * `createInvite` does, server-side) — these helpers only normalise
 * user/URL input and format a known code for display.
 * ------------------------------------------------------------------ */

/** Documented for completeness (matches the INV-1 contract's doc-id
 * alphabet) — NOT used to validate input client-side. `previewInvite`'s own
 * uniform `{available:false}` already covers "not a real code" for any
 * string of the right length; re-deriving alphabet validation here would
 * just be a second, possibly-drifting copy of a rule the engine owns. */
export const INVITE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_CODE_LENGTH = 8;

/** Strips anything that isn't a letter or digit and uppercases — turns
 * `"k7m4-pqx2"`, `"K7M4 PQX2"`, or a pasted `"K7M4-PQX2"` all into the same
 * `"K7M4PQX2"` the engine actually stores as the doc id. */
export function normalizeInviteCodeInput(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/** Does this URL segment hold an 8-character `invites/{CODE}` code? */
export function isEightCharacterInviteCode(raw: string): boolean {
  return normalizeInviteCodeInput(raw).length === INVITE_CODE_LENGTH;
}

/**
 * Is this URL segment really an old `/invite/<competitionId>` link? Decided on
 * the RAW segment, because a competition ID is case-sensitive and exact:
 *
 * - a Firestore auto-ID: exactly 20 letters and digits;
 * - a scheduled open competition: `open-yyyy-MM-dd` (engine
 *   `functions/src/domain/openCompetitions.ts`).
 *
 * Neither can be a shop code (4-7) or an invite code (8) once normalised (20
 * and 12 characters). Anything else is not a competition ID, so it must not
 * reach the legacy "You've been invited" page.
 */
export function isLegacyCompetitionId(segment: string): boolean {
  return /^(?:[A-Za-z0-9]{20}|open-\d{4}-\d{2}-\d{2})$/.test(segment);
}

/** `"K7M4PQX2"` -> `"K7M4-PQX2"`. Anything not exactly 8 normalised
 * characters is returned normalised-but-unformatted rather than guessed at
 * — callers only ever pass a code they already know is 8 characters
 * (fresh from `createInvite`/`listInvites`, or already routed through
 * `isEightCharacterInviteCode`). */
export function formatInviteCodeForDisplay(code: string): string {
  const normalized = normalizeInviteCodeInput(code);
  if (normalized.length !== INVITE_CODE_LENGTH) return normalized;
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

/** `"K7M4PQX2"` -> `"K7M4 PQX2"`. The shape the public invite page shows and
 * the app's "Join with a code" field accepts (JOIN-CODE-W). Same rule as
 * above: anything not exactly 8 normalised characters comes back
 * normalised-but-ungrouped. The organiser screens keep the hyphen form. */
export function formatInviteCodeSpaced(code: string): string {
  const normalized = normalizeInviteCodeInput(code);
  if (normalized.length !== INVITE_CODE_LENGTH) return normalized;
  return `${normalized.slice(0, 4)} ${normalized.slice(4)}`;
}

/**
 * The deep link the ileadit apps register (JOIN-CODE-A / JOIN-CODE-I):
 * `ileadit://invite/{CODE}` with the plain 8-character code. Always built
 * from a real invite code, never from a shop slug (the shop route resolves
 * the slug to its current round's invite code before this is called).
 */
export function buildAppInviteUrl(code: string): string {
  return `ileadit://invite/${normalizeInviteCodeInput(code)}`;
}

/**
 * The Play listing link for someone holding an invite. Google Play hands the
 * `referrer` value to the freshly installed app (Install Referrer API), so
 * `invite=<CODE>` survives the install. `code` is the code in the page's own
 * URL: a shop code (`BEAN26`) or an invite code (`K7M4PQX2`).
 */
export function playStoreInviteUrl(playUrl: string, code: string): string {
  const url = new URL(playUrl);
  url.searchParams.set("referrer", `invite=${normalizeInviteCodeInput(code)}`);
  return url.toString();
}

/**
 * The invite link host, per Paul's INV-1 decision: "Link host:
 * `https://ileadit-portal.web.app/invite/{CODE}` as ONE swappable constant
 * (ileadit.app not registered yet)." This is that one constant — every
 * invite URL in the codebase (the create-form's live preview, the
 * organiser panel's copy/QR actions, any future email/share text) must be
 * built through `buildInviteUrl` below, never string-concatenated ad hoc,
 * so a future domain swap is a one-line change.
 */
export const INVITE_BASE_URL = "https://ileadit.co.uk/invite"; // ileadit.co.uk registered 22 Sep 2026; must match the engine INVITE_LINK_BASE_URL

export function buildInviteUrl(code: string): string {
  return `${INVITE_BASE_URL}/${normalizeInviteCodeInput(code)}`;
}

/* ------------------------------------------------------------------ *
 * Shared failure surface for createInvite / listInvites / revokeInvite —
 * organiser-facing callables. `previewInvite`/`acceptInvite` have their own
 * shapes below (preview never throws for "invalid code"; accept overlaps
 * with the existing join-refusal surface).
 * ------------------------------------------------------------------ */

export interface InviteCallableFailure {
  code: FunctionsError["code"] | null;
  /** Verbatim `details.reason`, if the callable sends one. Never guessed. */
  reason: string | null;
  message: string;
  cause: unknown;
}

function isFunctionsError(error: unknown): error is FunctionsError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string" &&
    (error as { code: string }).code.startsWith("functions/")
  );
}

function toInviteCallableFailure(error: unknown, fallbackMessage: string): InviteCallableFailure {
  if (!isFunctionsError(error)) {
    return {
      code: null,
      reason: null,
      message: error instanceof Error ? error.message : fallbackMessage,
      cause: error,
    };
  }
  const details = error.details as { reason?: unknown } | undefined;
  return {
    code: error.code,
    reason: typeof details?.reason === "string" ? details.reason : null,
    message: error.message,
    cause: error,
  };
}

/** `createInvite` refused because nobody can join any more. The engine names a
 * reason once teams are locked, but sends only a message for a competition that
 * is finalising or finished. */
export function isInvitesClosedFailure(failure: InviteCallableFailure): boolean {
  return (
    failure.reason === "team-joins-closed" ||
    (failure.code === "functions/failed-precondition" &&
      failure.reason === null &&
      failure.message.includes("not open for invites"))
  );
}

export function inviteCallableFailureMessage(failure: InviteCallableFailure): string {
  const detail = [failure.code, failure.reason].filter(Boolean).join(": ");
  // Named reasons first: "rate-limited" shares a code with the 20-link limit.
  if (failure.reason === "rate-limited") {
    return "You've done that a lot in a short time. Wait a while, then try again.";
  }
  if (failure.reason === "team-unknown") {
    return "We couldn't find that team in this competition. Reload the page and try again.";
  }
  if (isInvitesClosedFailure(failure)) {
    return "New players can't join this competition any more, so you can't create an invite link.";
  }
  switch (failure.code) {
    case "functions/permission-denied":
      return "You don't have permission to manage invites for this competition.";
    case "functions/unauthenticated":
      return "You've been signed out. Sign in again and try once more.";
    case "functions/invalid-argument":
      return `Something about that wasn't valid${detail ? ` (${detail})` : ""}. Check the details and try again.`;
    case "functions/resource-exhausted":
      return "This competition has hit its invite-link limit (20 active links) — revoke one before creating another.";
    case "functions/not-found":
      return "This invite link doesn't exist any more.";
    default:
      return `Something went wrong${detail ? ` (${detail})` : ""} — try again, or email hello@ileadit.co.uk if it keeps happening.`;
  }
}

/* ------------------------------------------------------------------ *
 * createInvite — organiser only (creator, org owner/admin, or ileadit
 * admin claim; enforced server-side, mirrored client-side by
 * `useIsCompetitionOrganiser`).
 * ------------------------------------------------------------------ */

export interface CreateInviteInput {
  competitionId: string;
  /** <=40 chars per the INV-1 data model. Not enforced here beyond the
   * `<input maxLength>` on the form — the callable is the real boundary. */
  label?: string;
  /** ISO-8601 string — see this file's header comment on the Timestamp
   * wire-format assumption. Not exposed by the BUILD-1 form (label only,
   * per the ticket's explicit scope) — present for a future form that adds
   * it without needing a new wrapper. */
  expiresAt?: string;
  maxUses?: number;
  /** Team competitions only: whoever uses the link joins this team. */
  teamId?: string;
}

export interface CreateInviteResult {
  code: string;
  displayCode: string;
  url: string;
}

export type CreateInviteOutcome =
  | { status: "success"; result: CreateInviteResult }
  | { status: "failure"; failure: InviteCallableFailure };

export async function createInvite(input: CreateInviteInput): Promise<CreateInviteOutcome> {
  const callable = httpsCallable<CreateInviteInput, CreateInviteResult>(
    getFunctionsClient(),
    "createInvite",
  );
  // The engine's strict zod schema takes `label`/`expiresAt`/`maxUses` as
  // optional (absent is fine) but REFUSES null, and the Functions SDK turns
  // `undefined` into null on the wire. So an optional field with no value
  // must be left out of the payload, not sent (WEB-INVITE-FIXES-1).
  const label = typeof input.label === "string" ? input.label.trim() : "";
  const payload: CreateInviteInput = {
    competitionId: input.competitionId,
    ...(label ? { label } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    ...(typeof input.maxUses === "number" ? { maxUses: input.maxUses } : {}),
    ...(input.teamId ? { teamId: input.teamId } : {}),
  };
  try {
    const result = await callable(payload);
    return { status: "success", result: result.data };
  } catch (error) {
    return {
      status: "failure",
      failure: toInviteCallableFailure(error, "Couldn't create that invite link."),
    };
  }
}

/* ------------------------------------------------------------------ *
 * previewInvite — UNAUTHENTICATED. Every "this code doesn't lead anywhere
 * good" case (revoked, expired, exhausted, unknown code, or the
 * competition itself is finalising/finished) collapses to ONE uniform
 * `{available:false}` RESULT, not a thrown error — per the contract and
 * per BUILD item 1's "ONE uniform 'This invite isn't available' state" —
 * so a genuinely invalid/expired/revoked code is not distinguishable from
 * this result alone, by design (the contract deliberately doesn't leak
 * "which specific reason" to an unauthenticated visitor).
 * ------------------------------------------------------------------ */

export interface InvitePreviewAvailable {
  available: true;
  competitionId: string;
  competitionName: string | null;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  durationDays: number | null;
  /** Only ever "scheduled" or "active" here — finalising/finished
   * competitions fold into the uniform `available:false` case instead. */
  status: CompetitionStatus;
  /** Set only when `status === "active"` — "you're joining on day N". */
  dayNumber: number | null;
  playerCount: number | null;
  /**
   * Shop codes (engine `engine/shop-codes-1`): when `previewInvite` is called
   * with a 4-7 character shop code and the engine knows it, the response also
   * carries this block plus the current round's real 8-character
   * `inviteCode`. Absent on every older engine and on ordinary invite codes.
   * Read it through `readShopPreview`, never directly: the wire is untyped.
   */
  shop?: unknown;
  inviteCode?: unknown;
  /** Team competitions only: `[{ id, name, colour, members, full }]`. Read it
   * through `readInviteTeams`, never directly. */
  teams?: unknown;
  /** Set when the link is for one team of a team competition. */
  teamId?: unknown;
  /** Team competitions only: `true` after day 1, when an invite still works but
   * the player joins with no team. Read it through `isTeamJoinsClosed`. */
  teamJoinsClosed?: unknown;
}

/**
 * The shop block of a `previewInvite` response, validated field by field, or
 * `null` when there is no usable one (older engine, ordinary invite, or a
 * malformed block). `null` means "use the static shop list instead".
 *
 * Bad DATES do not reject the shop: the round and its code are still right, so
 * the days become `null` and the page simply leaves the dates out.
 */
export function readShopPreview(
  result: InvitePreviewAvailable,
): { shop: ShopRoundInfo; inviteCode: string } | null {
  const raw = result.shop;
  if (typeof raw !== "object" || raw === null) return null;
  const b = raw as Record<string, unknown>;
  const inviteCode = typeof result.inviteCode === "string" ? normalizeInviteCodeInput(result.inviteCode) : "";
  if (
    typeof b.code !== "string" ||
    typeof b.shopName !== "string" ||
    typeof b.roundNumber !== "number" ||
    typeof b.roundCount !== "number" ||
    !isEightCharacterInviteCode(inviteCode)
  ) {
    return null;
  }
  const { startDay, endDay } = b;
  const datesAreReal =
    typeof startDay === "string" &&
    typeof endDay === "string" &&
    parseDayRange(startDay, endDay) !== null;
  return {
    inviteCode,
    shop: {
      code: normalizeInviteCodeInput(b.code),
      shopName: b.shopName,
      roundNumber: b.roundNumber,
      roundCount: b.roundCount,
      startDay: datesAreReal ? startDay : null,
      endDay: datesAreReal ? endDay : null,
      status: typeof b.status === "string" ? b.status : null,
    },
  };
}

export interface InvitePreviewUnavailable {
  available: false;
  /** Shop codes only: `"shop-finished"` or `"unavailable"`. Absent for an
   * ordinary invite code and on engines from before shop codes. */
  reason?: unknown;
}

export type InvitePreviewResult = InvitePreviewAvailable | InvitePreviewUnavailable;

export type PreviewInviteOutcome =
  | { status: "success"; result: InvitePreviewResult }
  | { status: "failure"; failure: InviteCallableFailure };

export async function previewInvite(code: string): Promise<PreviewInviteOutcome> {
  const callable = httpsCallable<{ code: string }, InvitePreviewResult>(
    getFunctionsClient(),
    "previewInvite",
  );
  try {
    const result = await callable({ code: normalizeInviteCodeInput(code) });
    return { status: "success", result: result.data };
  } catch (error) {
    // A genuinely invalid code is NOT expected to reach this branch (it
    // resolves as `{available:false}` above) — this catches real failures
    // (network, malformed input rejected by zod, rate limits, etc), which
    // callers log and, on a shop link, show as an error with "Try again".
    return {
      status: "failure",
      failure: toInviteCallableFailure(error, "Couldn't load this invite."),
    };
  }
}

/* ------------------------------------------------------------------ *
 * acceptInvite — signed in only. Deliberately reuses
 * `competitionMembershipErrors.ts`'s existing join-refusal surface for the
 * "the invite is fine but the join itself is refused" case, per the
 * contract's "join refusals map to the existing join error codes."
 * ------------------------------------------------------------------ */

export interface AcceptInviteResult {
  competitionId: string;
  joined: boolean;
  alreadyMember: boolean;
  dayNumber: number | null;
  /** Team competitions only: the team the player is in. */
  teamId?: string;
}

/**
 * Two distinct failure shapes collapsed under one type: an invite-level
 * refusal (bad/expired/revoked/exhausted code — the contract says this
 * shares the SAME `failed-precondition` code class `previewInvite`'s
 * uniform failure would represent, with no further distinguishing
 * information) vs. a join-level refusal (the invite itself is fine, but
 * `joinCompetitionService` refuses the join for one of its own existing
 * reasons — already-active-past-window, LEAVE-1's no-rejoin guard,
 * finalising/finished, missing game state, config not seeded). Both throw
 * `failed-precondition` from the callable; there is no `details.reason` or
 * message substring documented yet that reliably tells them apart from the
 * client side, so this module makes its best-effort split using the SAME
 * message substrings `competitionMembershipErrors.ts` already keys off for
 * `joinCompetition`/`leaveCompetition` ("is not open for joining", "call
 * ensureAccount first", "game config is not seeded") — a message matching
 * one of those is treated as `join-refused`; anything else, including a
 * message this module doesn't recognise, is treated as `invite-unavailable`
 * (the safer default: it doesn't invent copy about the join gate for a
 * failure that might actually be about the invite itself). Re-verify this
 * split against Ivor's real callable source the moment it's readable.
 */
export type AcceptInviteFailure =
  | { kind: "invite-unavailable"; failure: InviteCallableFailure }
  /** The engine refuses a join until the player has confirmed they are 16+,
   * which only the app collects (`details.reason: "age-not-confirmed"`). */
  | { kind: "age-not-confirmed"; failure: InviteCallableFailure }
  | { kind: "join-refused"; failure: CompetitionMembershipFailure };

export type AcceptInviteOutcome =
  | { status: "success"; result: AcceptInviteResult }
  | { status: "failure"; failure: AcceptInviteFailure };

/** `details.reason` the engine sends when the player has not confirmed 16+. */
const AGE_NOT_CONFIRMED_REASON = "age-not-confirmed";

/** `details.reason` values the engine sends on `failed-precondition` from
 * both `joinCompetition` and `acceptInvite` (ILR-16-ENG overlap, INVITE-1). */
const JOIN_REFUSAL_REASONS = ["overlap", "invite-only"];

const JOIN_REFUSAL_MESSAGE_SUBSTRINGS = [
  "is not open for joining",
  "call ensureAccount first",
  "game config is not seeded",
];

export async function acceptInvite(
  code: string,
  /** The player's chosen team, when the invite names none. Left out when absent. */
  teamId?: string,
): Promise<AcceptInviteOutcome> {
  const callable = httpsCallable<{ code: string; teamId?: string }, AcceptInviteResult>(
    getFunctionsClient(),
    "acceptInvite",
  );
  try {
    const result = await callable({
      code: normalizeInviteCodeInput(code),
      ...(teamId ? { teamId } : {}),
    });
    return { status: "success", result: result.data };
  } catch (error) {
    if (isFunctionsError(error)) {
      const failure = toInviteCallableFailure(error, "Couldn't accept that invite.");
      if (failure.reason === AGE_NOT_CONFIRMED_REASON) {
        return { status: "failure", failure: { kind: "age-not-confirmed", failure } };
      }
    }
    if (readTeamJoinReason(error) || readCapacityReason(error)) {
      return {
        status: "failure",
        failure: { kind: "join-refused", failure: toCompetitionMembershipFailure(error) },
      };
    }
    if (
      isFunctionsError(error) &&
      error.code === "functions/failed-precondition" &&
      (JOIN_REFUSAL_REASONS.includes(toInviteCallableFailure(error, "").reason ?? "") ||
        JOIN_REFUSAL_MESSAGE_SUBSTRINGS.some((substring) => error.message.includes(substring)))
    ) {
      return {
        status: "failure",
        failure: { kind: "join-refused", failure: toCompetitionMembershipFailure(error) },
      };
    }
    return {
      status: "failure",
      failure: {
        kind: "invite-unavailable",
        failure: toInviteCallableFailure(error, "Couldn't accept that invite."),
      },
    };
  }
}

export function acceptInviteFailureMessage(
  failure: AcceptInviteFailure,
  /** The code to name in the age-not-confirmed message (already formatted for display). */
  displayCode?: string,
): string {
  if (failure.kind === "age-not-confirmed") {
    return displayCode
      ? `Finish setting up your account in the ileadit app first, then join with code ${displayCode} in the app or here.`
      : "Finish setting up your account in the ileadit app first, then join with your code in the app or here.";
  }
  if (failure.kind === "join-refused") {
    return competitionMembershipFailureMessage(failure.failure, "join");
  }
  return "This invite isn't available any more — it may have been revoked, expired, run out of uses, or point to a competition that's no longer open to new joins.";
}

/* ------------------------------------------------------------------ *
 * listInvites / revokeInvite — organiser only.
 * ------------------------------------------------------------------ */

export type InviteStatus = "active" | "revoked" | "expired" | "exhausted";

export interface InviteSummary {
  code: string;
  displayCode: string;
  url: string;
  label: string | null;
  /** ISO-8601 string — see this file's header comment. */
  createdAt: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  status: InviteStatus;
  /** Set when the link is for one team. Absent on a general invite. */
  teamId?: unknown;
}

export type ListInvitesOutcome =
  | { status: "success"; invites: InviteSummary[] }
  | { status: "failure"; failure: InviteCallableFailure };

export async function listInvites(competitionId: string): Promise<ListInvitesOutcome> {
  const callable = httpsCallable<{ competitionId: string }, { invites: InviteSummary[] }>(
    getFunctionsClient(),
    "listInvites",
  );
  try {
    const result = await callable({ competitionId });
    return { status: "success", invites: result.data.invites };
  } catch (error) {
    return {
      status: "failure",
      failure: toInviteCallableFailure(error, "Couldn't load invite links."),
    };
  }
}

export type RevokeInviteOutcome =
  | { status: "success" }
  | { status: "failure"; failure: InviteCallableFailure };

export async function revokeInvite(code: string): Promise<RevokeInviteOutcome> {
  const callable = httpsCallable<{ code: string }, { revoked: boolean }>(
    getFunctionsClient(),
    "revokeInvite",
  );
  try {
    await callable({ code: normalizeInviteCodeInput(code) });
    return { status: "success" };
  } catch (error) {
    return {
      status: "failure",
      failure: toInviteCallableFailure(error, "Couldn't revoke that invite link."),
    };
  }
}
