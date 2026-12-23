import type { FunctionsError } from "firebase/functions";
import { DURATION_OUT_OF_RANGE_MESSAGE, START_TIME_IN_PAST_MESSAGE } from "./competitionScheduleRules";

/** Shown for any engine `invalid-argument` refusal that cannot be confidently
 * tied to the start time or the length. Never a raw Firebase code or message. */
export const ENGINE_INVALID_ARGUMENT_FALLBACK_MESSAGE = "We couldn't create the competition. Try again.";

/**
 * Failure surface for the `createCompetition` callable (P1.3, Ivor, branch
 * `engine/p1-create-competition` as of 2026-09-20 — **not deployed**, and
 * this module was written against the P1.4 ticket's description of the
 * contract, not by reading the callable's source, because that source
 * isn't merged anywhere this agent can read it).
 *
 * Unlike `engineErrors.ts` / `authErrors.ts`, this module deliberately does
 * NOT enumerate a closed set of real `details.reason` strings — nobody has
 * confirmed what they are yet. What it does instead, per the P1.4 ticket's
 * explicit instruction ("surface them distinctly... do not collapse them
 * to one message"), is keep `code` (the standard `FunctionsErrorCode` —
 * `invalid-argument`, `permission-denied`, `failed-precondition`, etc.) and
 * `reason` (whatever `details.reason` says, verbatim, never guessed) as
 * SEPARATE fields, so a caller can branch on `code` today and gains
 * `reason` for free the moment the callable starts sending one.
 *
 * When Ivor's callable ships and its source is readable, re-derive the real
 * reason strings from it (the same way `engineErrors.ts`'s header comment
 * cites exact source lines) and consider upgrading this to a closed enum
 * matching that pattern.
 */
export interface CreateCompetitionFailure {
  /** The Functions SDK's own error code, e.g. `"functions/invalid-argument"`.
   * `null` when the thrown value wasn't a `FunctionsError` at all (a plain
   * network exception, for instance). */
  code: FunctionsError["code"] | null;
  /** Verbatim `details.reason`, if the callable sent one. Never guessed. */
  reason: string | null;
  /** Verbatim `details.field`: the input a word-filter refusal is about. */
  field: string | null;
  message: string;
  /** The original error, for logging — never swallow it. */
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

export function toCreateCompetitionFailure(error: unknown): CreateCompetitionFailure {
  if (!isFunctionsError(error)) {
    return {
      code: null,
      reason: null,
      field: null,
      message: error instanceof Error ? error.message : "Something went wrong creating that competition.",
      cause: error,
    };
  }

  const details = error.details as { reason?: unknown; field?: unknown } | undefined;
  return {
    code: error.code,
    reason: typeof details?.reason === "string" ? details.reason : null,
    field: typeof details?.field === "string" ? details.field : null,
    message: error.message,
    cause: error,
  };
}

/**
 * Maps an engine `invalid-argument` refusal to the SAME sentence the form's own
 * check shows for a past start or an out-of-range length (the sentences live in
 * `competitionScheduleRules.ts`, shared with the admin editor). The callable's
 * `details.reason` strings are not confirmed, so this matches defensively on
 * the text that is present; anything else gets the neutral fallback.
 */
function invalidArgumentFailureMessage(failure: CreateCompetitionFailure): string {
  const haystack = `${failure.reason ?? ""} ${failure.message}`.toLowerCase();
  if (haystack.includes("start") || haystack.includes("past")) {
    return START_TIME_IN_PAST_MESSAGE;
  }
  if (haystack.includes("duration") || haystack.includes("days")) {
    return DURATION_OUT_OF_RANGE_MESSAGE;
  }
  return ENGINE_INVALID_ARGUMENT_FALLBACK_MESSAGE;
}

/** Names no numbers: the engine's bounds are configurable, so ours may differ. */
const BAD_TEAM_SIZE_MESSAGE =
  "Check the team sizes: the smallest can't be more than the biggest, and both must be in the allowed range.";
/** Next to each size field. The refusal doesn't say which of the two is wrong. */
export const TEAM_SIZE_REFUSED_FIELD_MESSAGE = "Check this team size.";

export function isTeamSizeRefusal(failure: CreateCompetitionFailure): boolean {
  return failure.reason === "bad-team-size";
}

const NAME_NOT_ALLOWED_MESSAGE = "That text is not allowed. Try different wording.";
export const TEAM_NAME_NOT_ALLOWED_MESSAGE = "That team name is not allowed. Try a different one.";

/** The 0-based team a word-filter refusal is about, or null when the refusal
 * is about something else. */
export function refusedTeamNameIndex(failure: CreateCompetitionFailure): number | null {
  if (failure.reason !== "name-not-allowed") return null;
  const match = /^teams\.(\d+)\.name$/.exec(failure.field ?? "");
  return match ? Number(match[1]) : null;
}

/** Refusals the engine names with a `details.reason`. Checked before `code`,
 * because several share a code with an unrelated refusal. */
function namedReasonMessage(failure: CreateCompetitionFailure): string | null {
  switch (failure.reason) {
    case "teams-disabled":
      return "Team competitions aren't available yet. Choose Individual to create this competition now.";
    case "too-many-teams":
      return "That's too many teams. Remove some and try again.";
    case "bad-team-size":
      return BAD_TEAM_SIZE_MESSAGE;
    case "team-prize-not-allowed":
      return "Team competitions can't have a prize.";
    case "team-sponsor-not-allowed":
      return "Team competitions can't have a sponsor.";
    case "team-invite-only-required":
      return "Team competitions have to be invite only.";
    case "name-not-allowed":
      return refusedTeamNameIndex(failure) === null ? NAME_NOT_ALLOWED_MESSAGE : TEAM_NAME_NOT_ALLOWED_MESSAGE;
    default:
      return null;
  }
}

/**
 * Page-level copy for a `CreateCompetitionFailure`. `code` drives copy for
 * the handful of outcomes worth explaining specifically (permission,
 * validation, session expiry); everything else falls back to a fixed
 * message. WEB-CREATE-GUARD: the raw `code`/`reason` (real Functions SDK text
 * such as `functions/invalid-argument`) is never put on screen. It stays on the
 * failure object for logging.
 */
export function createCompetitionFailureMessage(failure: CreateCompetitionFailure): string {
  const named = namedReasonMessage(failure);
  if (named) return named;

  switch (failure.code) {
    case "functions/permission-denied":
      return "You don't have permission to create competitions. If you think this is wrong, email hello@ileadit.co.uk.";
    case "functions/invalid-argument":
      return invalidArgumentFailureMessage(failure);
    case "functions/unauthenticated":
      return "You've been signed out. Sign in again and try creating this competition once more.";
    case "functions/resource-exhausted":
      return "You've hit a limit on your plan. Contact hello@ileadit.co.uk if you need more room.";
    default:
      return "We couldn't create that competition. Please try again, or email hello@ileadit.co.uk if it keeps happening.";
  }
}
