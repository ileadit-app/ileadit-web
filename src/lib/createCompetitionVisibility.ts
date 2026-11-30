/**
 * Who can see a competition while it is being created: the notice and the
 * confirmation step on the create form (WEB-CREATE-GUARD, audit finding
 * WEB-H5, re-applied on today's code as WEB-CREATE-GUARD-REFRESH).
 *
 * PR #12 was written when EVERY competition made here was public and private
 * ones did not exist ("Private competitions aren't available yet"). That is no
 * longer true: the form now has Invite only (INVITE-2) and Local to (LOCAL-2).
 * So the notice depends on what the organiser has chosen:
 *
 *   - `invite-only`: not listed in the app; only people with an invite link can
 *     join. Nothing to warn about, so there is no notice and no confirmation.
 *   - `local`:       listed in the app to players whose home town is near the
 *     chosen town. Strangers can still find and join it, so it keeps the notice
 *     and the confirmation.
 *   - `everyone`:    listed to everyone with the app. Keeps the notice and the
 *     confirmation.
 *
 * The confirmation is per mode: a tick given while reading "everyone" does not
 * carry over to "local" (see `CreateCompetitionForm`), because the sentence the
 * organiser agreed to has changed.
 */

export type CreateVisibilityMode = "everyone" | "local" | "invite-only";

export function createVisibilityMode(inviteOnly: boolean, hasLocalTown: boolean): CreateVisibilityMode {
  if (inviteOnly) return "invite-only";
  return hasLocalTown ? "local" : "everyone";
}

/** Only modes that list the competition to strangers need the confirmation. */
export function visibilityNeedsConfirmation(mode: CreateVisibilityMode): boolean {
  return mode !== "invite-only";
}

export const VISIBILITY_NOTICE_EVERYONE =
  "Anyone with the ileadit app can see and join this competition. Tick Invite only above if you want to limit it to people you invite.";

export function visibilityNoticeLocal(cityName: string, radiusKm: number): string {
  return `Players whose home town is within ${radiusKm} km of ${cityName} can see and join this competition in the app.`;
}

export const VISIBILITY_CONFIRM_LABEL =
  "I understand people who can see this competition can join it.";

export const VISIBILITY_CONFIRM_REQUIRED_MESSAGE =
  "Confirm you understand before creating this competition.";
