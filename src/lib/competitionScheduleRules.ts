/**
 * The ONE set of schedule rules for a competition: a start time that is not in
 * the past, and a length that is a whole number of days from 1 to 90. These are
 * the same limits the engine enforces, so a form and the engine's own refusal
 * show the identical sentence.
 *
 * Two screens use this module, and nothing else may carry its own copy:
 *   - the create form (`CreateCompetitionForm.tsx`) and the mapping of the
 *     engine's refusal to a message (`createCompetitionErrors.ts`);
 *   - the admin editor (`CompetitionEditor.tsx`, `/admin/competitions`) and its
 *     refusal mapping (`manageCompetitionErrors.ts`).
 *
 * What stays in each caller is only the glue around the rules: turning the
 * typed wall-clock value into an instant in the competition's zone, and when to
 * run the check (the editor checks a field only if it changed; the create form
 * checks every field, every time). Change a limit or a sentence here and both
 * screens move together; `createCompetitionSchedule.test.tsx` pins that.
 * PR #12's own `createCompetitionGuard.ts` is not carried over.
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
