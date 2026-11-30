/**
 * The schedule rules the admin competition editor (`/admin/competitions`)
 * checks before it sends anything: a start time that is not in the past, and a
 * length that is a whole number of days from 1 to 90. These are the same
 * limits the engine enforces, so the editor and the engine's own refusal (see
 * `manageCompetitionErrors.ts`) show the identical sentence.
 *
 * Only what the editor uses lives here. The create form has its own copy of
 * similar rules on the unmerged `fix/create-competition-guard` (PR #12); it
 * will adopt this module when that PR is reconciled. Until then this module
 * deliberately does not import from, or share a file name with, that branch's
 * `createCompetitionGuard.ts`.
 */

/** Cap on competition length. Mirrors the engine's MAX_COMPETITION_DAYS
 * (`functions/src/config/constants.ts`), which is the real boundary; change
 * both together. */
const MAX_COMPETITION_DAYS = 90;

/** The engine has never accepted anything below this. */
const MIN_COMPETITION_DAYS = 1;

export const START_TIME_IN_PAST_MESSAGE = "Choose a start date and time that isn't in the past.";

export const DURATION_OUT_OF_RANGE_MESSAGE = `A competition can last from ${MIN_COMPETITION_DAYS} to ${MAX_COMPETITION_DAYS} days.`;

/** `startInstant >= now` is accepted (a start of exactly "now" isn't worth
 * refusing); only a strictly-past instant is rejected. `now` is a parameter so
 * the form and a fake-timer test run the same logic. */
export function isStartTimeInPast(startInstant: Date, now: Date): boolean {
  return startInstant.getTime() < now.getTime();
}

export function isDurationDaysInRange(durationDays: number): boolean {
  return (
    Number.isInteger(durationDays) &&
    durationDays >= MIN_COMPETITION_DAYS &&
    durationDays <= MAX_COMPETITION_DAYS
  );
}
