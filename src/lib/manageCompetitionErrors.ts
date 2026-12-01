import type { FunctionsError } from "firebase/functions";
import { DURATION_OUT_OF_RANGE_MESSAGE, START_TIME_IN_PAST_MESSAGE } from "./competitionScheduleRules";

/**
 * Shared failure surface for the two admin callables behind
 * `/admin/competitions`: `updateCompetitionDetails` and `deleteCompetition`
 * (engine branch `engine/manage-competitions-1`, Ivor, NOT deployed or merged
 * when this was written). Built against the contract in ticket
 * WEB-MANAGE-COMPS-1, with one fact read from the engine's main branch
 * (`functions/src/services/contentFilter.ts`): a content-filter refusal is
 * `invalid-argument` with `details: { reason: "name-not-allowed", field }`,
 * where `field` names the offending input (`"name"` or `"description"`) and
 * never the blocked word.
 *
 * Contract reasons, all read from `details.reason` FIRST, never from message
 * text:
 *   - `invalid-argument` + `name-not-allowed`            (field in `details.field`)
 *   - `failed-precondition` + `already-started`          (schedule change or delete after start)
 *   - `failed-precondition` + `unavailable`              (hidden competition)
 *   - `failed-precondition` + `members-overlap`          (new dates clash with another competition a member is in)
 *   - `failed-precondition` + `has-challenges`           (delete refused; the engine says none can exist before the start)
 *   - `permission-denied` + `not-authorized`
 *   - `not-found`
 *
 * Plain `invalid-argument` (no reason) covers the start-time and length
 * limits, which the contract says match `createCompetition`. Their reason
 * strings are unconfirmed, so those are recognised by a light message check
 * and otherwise fall to a generic line. Raw codes, reasons and engine
 * messages are never shown to the user.
 */
export type ManageCompetitionFailureReason =
  | "name-not-allowed"
  | "already-started"
  | "unavailable"
  | "members-overlap"
  | "has-challenges"
  | "not-authorized"
  | "not-found"
  | "unauthenticated"
  | "invalid-argument"
  | "nothing-to-change"
  | "unknown";

/** The form field an engine refusal belongs next to, when it names one. */
export type ManageCompetitionField = "name" | "description" | "startTime" | "durationDays";

export interface ManageCompetitionFailure {
  reason: ManageCompetitionFailureReason;
  field: ManageCompetitionField | null;
  code: FunctionsError["code"] | null;
  /** The original thrown value, for logging. Never shown to the user. */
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

function fieldFromDetails(value: unknown): ManageCompetitionField | null {
  return value === "name" || value === "description" ? value : null;
}

export function toManageCompetitionFailure(error: unknown): ManageCompetitionFailure {
  if (!isFunctionsError(error)) {
    return { reason: "unknown", field: null, code: null, cause: error };
  }
  const details = (error.details ?? {}) as { reason?: unknown; field?: unknown };
  const detailReason = typeof details.reason === "string" ? details.reason : null;
  const base = { code: error.code, cause: error };

  switch (error.code) {
    case "functions/invalid-argument": {
      if (detailReason === "name-not-allowed") {
        return { ...base, reason: "name-not-allowed", field: fieldFromDetails(details.field) };
      }
      const text = (typeof error.message === "string" ? error.message : "").toLowerCase();
      if (text.includes("start")) return { ...base, reason: "invalid-argument", field: "startTime" };
      if (text.includes("duration")) return { ...base, reason: "invalid-argument", field: "durationDays" };
      return { ...base, reason: "invalid-argument", field: null };
    }
    case "functions/failed-precondition":
      if (detailReason === "already-started") return { ...base, reason: "already-started", field: null };
      if (detailReason === "unavailable") return { ...base, reason: "unavailable", field: null };
      if (detailReason === "members-overlap") return { ...base, reason: "members-overlap", field: null };
      if (detailReason === "has-challenges") return { ...base, reason: "has-challenges", field: null };
      return { ...base, reason: "unknown", field: null };
    case "functions/permission-denied":
      return { ...base, reason: "not-authorized", field: null };
    case "functions/not-found":
      return { ...base, reason: "not-found", field: null };
    case "functions/unauthenticated":
      return { ...base, reason: "unauthenticated", field: null };
    default:
      return { ...base, reason: "unknown", field: null };
  }
}

export type ManageCompetitionAction = "save" | "delete";

/** Plain-words copy for a failure: the page-level line. Refusals that name a
 * field also get inline copy from `manageCompetitionFieldMessage`. */
export function manageCompetitionFailureMessage(
  failure: ManageCompetitionFailure,
  action: ManageCompetitionAction,
): string {
  switch (failure.reason) {
    case "already-started":
      return action === "delete"
        ? "This competition has already started, so it can't be deleted."
        : "This competition has already started, so its start date and length can't be changed. Your changes weren't saved.";
    case "unavailable":
      return "This competition has been hidden, so it can't be changed.";
    case "members-overlap":
      return "Some members are in another competition at those dates. Your changes weren't saved. Pick a start date and length that don't clash.";
    case "has-challenges":
      return "This competition has challenges in progress, so it can't be deleted.";
    case "not-authorized":
      return "This account isn't allowed to do that.";
    case "not-found":
      return "This competition no longer exists. The list has been refreshed.";
    case "unauthenticated":
      return "You've been signed out. Sign in again and try once more.";
    case "name-not-allowed":
      return "Some of that text isn't allowed. Change it and try again.";
    case "nothing-to-change":
      return "There's nothing to save yet. Change something first.";
    case "invalid-argument":
      return "One of the values isn't valid. Check the fields and try again.";
    default:
      return action === "delete"
        ? "We couldn't delete that competition. Please try again."
        : "We couldn't save those changes. Please try again.";
  }
}

/** Inline copy for the field an engine refusal names, or `null` when it names
 * none (then the page-level line carries it). */
export function manageCompetitionFieldMessage(failure: ManageCompetitionFailure): string | null {
  if (failure.reason === "name-not-allowed") {
    if (failure.field === "name") return "That name isn't allowed. Please choose a different one.";
    if (failure.field === "description") return "That description isn't allowed. Please reword it.";
    return null;
  }
  if (failure.reason === "invalid-argument") {
    if (failure.field === "startTime") return START_TIME_IN_PAST_MESSAGE;
    if (failure.field === "durationDays") return DURATION_OUT_OF_RANGE_MESSAGE;
  }
  return null;
}
