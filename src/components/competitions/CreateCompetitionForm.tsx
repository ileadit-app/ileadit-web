"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ErrorBanner, FieldError } from "@/components/auth/formFields";
import { NumberField, SelectField, TextAreaField, TextField, ToggleField } from "@/components/forms/fields";
import { CityPicker } from "@/components/forms/CityPicker";
import { ArtworkUploadField } from "./ArtworkUploadField";
import { CompetitionHero } from "./CompetitionHero";
import {
  BANNER_UPLOAD_GUIDANCE,
  LOGO_UPLOAD_GUIDANCE,
  createDraftCompetitionId,
} from "@/lib/competitionArtwork";
import { SPONSOR_NAME_MAX_LENGTH, createCompetition, validateSponsorName } from "@/lib/createCompetition";
import {
  TEAM_NAME_NOT_ALLOWED_MESSAGE,
  TEAM_SIZE_REFUSED_FIELD_MESSAGE,
  createCompetitionFailureMessage,
  isTeamSizeRefusal,
  refusedTeamNameIndex,
} from "@/lib/createCompetitionErrors";
import {
  DEFAULT_MAX_TEAM_SIZE,
  DEFAULT_MIN_TEAM_SIZE,
  initialTeamDrafts,
  isTeamsEnabled,
  teamCountError,
  toTeamInputs,
  validateTeamDrafts,
  validateTeamSizes,
  type TeamSizeErrors,
  type TeamDraft,
} from "@/lib/teams";
import { CompetitionFormatField, TeamSizeFields, TeamsEditor, type CompetitionFormat } from "./TeamsEditor";
import {
  DURATION_OUT_OF_RANGE_MESSAGE,
  START_TIME_IN_PAST_MESSAGE,
  isDurationDaysInRange,
  isStartTimeInPast,
} from "@/lib/competitionScheduleRules";
import {
  VISIBILITY_CONFIRM_LABEL,
  VISIBILITY_CONFIRM_REQUIRED_MESSAGE,
  VISIBILITY_NOTICE_EVERYONE,
  createVisibilityMode,
  visibilityNeedsConfirmation,
  visibilityNoticeLocal,
  type CreateVisibilityMode,
} from "@/lib/createCompetitionVisibility";
import {
  DEFAULT_LOCAL_RADIUS_KM,
  LOCAL_RADIUS_OPTIONS_KM,
  LOCAL_TO_HELP_TEXT,
} from "@/lib/localTo";
import type { CitySearchResult } from "@/lib/searchCities";
import {
  detectBrowserTimeZone,
  getTimeZoneOptions,
  isValidTimeZone,
  parseDateTimeLocalValue,
  zonedWallTimeToDate,
} from "@/lib/timeZones";

const NAME_MAX_LENGTH = 80; // firestore.rules:243 — mirrored, not invented.

interface FieldErrors {
  name?: string;
  startTime?: string;
  durationDays?: string;
  timeZone?: string;
  sponsorName?: string;
  confirm?: string;
  teamCount?: string;
}

/** The distance select works in strings; "25 km" <-> 25. */
const RADIUS_LABELS = LOCAL_RADIUS_OPTIONS_KM.map((km) => `${km} km`);
function radiusFromLabel(label: string): number {
  const km = Number.parseInt(label, 10);
  return (LOCAL_RADIUS_OPTIONS_KM as readonly number[]).includes(km) ? km : DEFAULT_LOCAL_RADIUS_KM;
}

/** INVITE-2. Wording is fixed by the ticket; "Invite only" is about who can
 * join, so the copy sticks to that. */
export const INVITE_ONLY_HELP_TEXT =
  "Only people you send an invite link to can join. It won't appear in the app's list of competitions.";
const INVITE_ONLY_BLOCKS_LOCAL_TEXT = "Invite-only competitions aren't shown to local players.";
const LOCAL_BLOCKS_INVITE_ONLY_TEXT =
  "Local competitions can't be invite only. Clear the town to change this.";

const TEAMS_INVITE_ONLY_TEXT =
  "Team competitions are invite only. Only people you send an invite link to can join.";
const TEAMS_NO_SPONSOR_TEXT = "Team competitions can't have a sponsor.";

const SPONSOR_NAME_HELP_TEXT =
  "Shown in the app as 'Sponsored by …'. Leave blank if there's no sponsor.";

/**
 * The competition creation form (P1.4). Only rendered once
 * `CreateCompetitionGate` has resolved the capability check to `"allowed"`
 * — see that component for the permission gate this form deliberately does
 * NOT duplicate.
 *
 * Fields sent match the `createCompetition` callable's contract exactly
 * (`src/lib/createCompetition.ts`): `name`, `startTime`, `durationDays`,
 * `timeZone`, `description`, `imageUrl`, `backgroundImageUrl`, `sponsorName`
 * (optional, trimmed 1-40 chars, omitted when blank). Nothing
 * engine-derived (`startDate`, `endDate`, `status`, `playerCount`) is ever
 * collected as an input here — there is no field for any of them below.
 *
 * Client-side validation mirrors the server rules this agent could actually
 * read (`firestore.rules:243-246`: name ≤ 80 chars, `durationDays` a
 * positive integer, `startTime` required) so a user gets fast feedback for
 * the common mistakes — but it is NOT the real check. The callable
 * re-validates every one of these server-side, and end-to-end submission
 * is UNVERIFIED (Ivor's callable isn't deployed — see
 * `src/lib/createCompetition.ts`'s header comment). Client validation
 * failing closed here is a UX nicety, not a security or correctness
 * guarantee.
 *
 * WEB-CREATE-GUARD (Paul-approved, audit findings WEB-H5/WEB-M6), refreshed
 * onto today's form: (a) the start/length checks are the SHARED rules in
 * `competitionScheduleRules.ts`, the same module the admin editor uses, and are
 * re-run at submit time (the page can sit open past the chosen start); (b) a
 * visible notice says who can see the competition, and an explicit
 * unticked-by-default confirmation (never `window.confirm`) must be ticked
 * before the submit button enables, unless the competition is invite only. See
 * `createCompetitionVisibility.ts` for why invite only is exempt.
 */
export function CreateCompetitionForm() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [startTimeValue, setStartTimeValue] = useState("");
  const [durationDaysValue, setDurationDaysValue] = useState("7");
  const [timeZone, setTimeZone] = useState(() => detectBrowserTimeZone());
  const [description, setDescription] = useState("");
  const [chosenSponsorName, setSponsorName] = useState("");
  const [chosenLocalTown, setLocalTown] = useState<CitySearchResult | null>(null);
  const [chosenRadiusLabel, setLocalRadiusLabel] = useState(`${DEFAULT_LOCAL_RADIUS_KM} km`);
  // INVITE-2: mutually exclusive with `localTown`. Ticking clears the town
  // and disables the Local to fields; picking a town disables the tick box.
  const [chosenInviteOnly, setInviteOnly] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [backgroundImageUrl, setBackgroundImageUrl] = useState<string | null>(null);

  /**
   * The folder competition artwork is uploaded into while this form is
   * open. Client-minted, once per mounted form, because the engine mints
   * the real competition id and does not hand it back until AFTER
   * `createCompetition` has been called with the image URLs already in
   * its payload — see `createDraftCompetitionId` for the full reasoning
   * and what it costs when a form is abandoned.
   */
  const [draftId] = useState(() => createDraftCompetitionId());

  // WEB-TEAMS-PORTAL-1. The draft teams survive a switch back to Individual but
  // are only checked and sent while Teams is chosen. With the flag off there is
  // no choice to make, so this can only ever be "individual".
  const [format, setFormat] = useState<CompetitionFormat>("individual");
  const [teamDrafts, setTeamDrafts] = useState<TeamDraft[]>(initialTeamDrafts);
  const [minTeamSize, setMinTeamSize] = useState(`${DEFAULT_MIN_TEAM_SIZE}`);
  const [maxTeamSize, setMaxTeamSize] = useState(`${DEFAULT_MAX_TEAM_SIZE}`);
  const [showTeamErrors, setShowTeamErrors] = useState(false);
  /** A name the engine's word filter refused: shown until that name changes. */
  const [refusedTeam, setRefusedTeam] = useState<{ key: number; name: string } | null>(null);
  /** The pair of sizes the engine refused: shown on both until either changes. */
  const [refusedSizes, setRefusedSizes] = useState<{ min: string; max: string } | null>(null);
  const isTeamCompetition = isTeamsEnabled() && format === "teams";

  // The engine refuses a team competition that has a sponsor or isn't invite
  // only. These override the organiser's choices rather than replace them, so
  // switching back to Individual restores what was there. Everything below
  // reads these, never the `chosen...` values.
  const inviteOnly = isTeamCompetition || chosenInviteOnly;
  const sponsorName = isTeamCompetition ? "" : chosenSponsorName;
  const localTown = isTeamCompetition ? null : chosenLocalTown;
  const localRadiusLabel = isTeamCompetition ? `${DEFAULT_LOCAL_RADIUS_KM} km` : chosenRadiusLabel;

  const teamErrors: Record<number, string> = showTeamErrors ? validateTeamDrafts(teamDrafts) : {};
  if (refusedTeam && teamDrafts.some((d) => d.key === refusedTeam.key && d.name === refusedTeam.name)) {
    teamErrors[refusedTeam.key] ??= TEAM_NAME_NOT_ALLOWED_MESSAGE;
  }

  const teamSizeErrors: TeamSizeErrors = showTeamErrors ? validateTeamSizes(minTeamSize, maxTeamSize) : {};
  if (refusedSizes && refusedSizes.min === minTeamSize && refusedSizes.max === maxTeamSize) {
    teamSizeErrors.min ??= TEAM_SIZE_REFUSED_FIELD_MESSAGE;
    teamSizeErrors.max ??= TEAM_SIZE_REFUSED_FIELD_MESSAGE;
  }

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pageError, setPageError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Lazy initializer, not a plain call at render time and not a `useRef`
  // read during render (React's react-hooks/refs rule flags the latter) —
  // this list is static for the component's lifetime, so it only needs to
  // be computed once, on mount.
  const [timeZoneOptions] = useState(() => getTimeZoneOptions());

  // Which visibility sentence the organiser has agreed to, or null. Held as the
  // MODE (not a boolean) so a tick given for "everyone" is not silently
  // carried over to "local" when the sentence changes. Unticked by default,
  // every time: a per-creation confirmation, never a remembered setting.
  const visibilityMode: CreateVisibilityMode = createVisibilityMode(inviteOnly, localTown !== null);
  const needsConfirmation = visibilityNeedsConfirmation(visibilityMode);
  const [confirmedMode, setConfirmedMode] = useState<CreateVisibilityMode | null>(null);
  const confirmed = !needsConfirmation || confirmedMode === visibilityMode;
  const confirmCheckboxId = useId();
  const confirmErrorId = `${confirmCheckboxId}-error`;

  /**
   * Always re-run fresh (never memoised) and called again by `handleSubmit`
   * right before the callable fires: a form left open past its chosen start
   * time must be caught at submission, not only while typing. `now` is a
   * parameter so the rule runs the same way under a fake clock.
   */
  function validate(now: Date = new Date()): FieldErrors {
    const errors: FieldErrors = {};

    const trimmedName = name.trim();
    if (!trimmedName) {
      errors.name = "Give your competition a name.";
    } else if (trimmedName.length > NAME_MAX_LENGTH) {
      errors.name = `Keep it under ${NAME_MAX_LENGTH} characters.`;
    }

    const parts = parseDateTimeLocalValue(startTimeValue);
    const zoneIsValid = Boolean(timeZone) && isValidTimeZone(timeZone);
    if (!parts) {
      errors.startTime = "Choose when this competition starts.";
    } else if (zoneIsValid) {
      // Converted IN the chosen time zone (the same conversion handleSubmit
      // sends), never the typed digits compared naively against `now`.
      if (isStartTimeInPast(zonedWallTimeToDate(parts, timeZone), now)) {
        errors.startTime = START_TIME_IN_PAST_MESSAGE;
      }
    }

    const durationDays = Number(durationDaysValue);
    if (durationDaysValue.trim() === "" || !isDurationDaysInRange(durationDays)) {
      errors.durationDays = DURATION_OUT_OF_RANGE_MESSAGE;
    }

    if (!zoneIsValid) {
      errors.timeZone = "Choose a valid time zone.";
    }

    const sponsorProblem = validateSponsorName(sponsorName);
    if (sponsorProblem === "too-long") {
      errors.sponsorName = `Keep the sponsor name to ${SPONSOR_NAME_MAX_LENGTH} characters or fewer.`;
    } else if (sponsorProblem === "control-characters") {
      errors.sponsorName = "Use plain text only for the sponsor name.";
    }

    if (isTeamCompetition) {
      const countProblem = teamCountError(teamDrafts.length);
      if (countProblem) errors.teamCount = countProblem;
    }

    if (!confirmed) {
      errors.confirm = VISIBILITY_CONFIRM_REQUIRED_MESSAGE;
    }

    return errors;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPageError(null);

    const errors = validate();
    setFieldErrors(errors);
    setShowTeamErrors(isTeamCompetition);
    const teamsAreValid =
      !isTeamCompetition ||
      (Object.keys(validateTeamDrafts(teamDrafts)).length === 0 &&
        Object.keys(validateTeamSizes(minTeamSize, maxTeamSize)).length === 0);
    if (Object.keys(errors).length > 0 || !teamsAreValid) return;

    const parts = parseDateTimeLocalValue(startTimeValue);
    if (!parts) return; // Unreachable — validate() above already caught this.

    setSubmitting(true);
    const outcome = await createCompetition({
      name: name.trim(),
      // Wall-clock time as typed, interpreted IN the chosen time zone (not
      // the browser's own zone) — see zonedWallTimeToDate's comment for why
      // this conversion exists at all.
      startTime: zonedWallTimeToDate(parts, timeZone),
      durationDays: Number(durationDaysValue),
      timeZone,
      description: description.trim() || undefined,
      // Firebase Storage download URLs, produced by ArtworkUploadField —
      // the callable's schema is unchanged and still takes any valid URL
      // (`imageUrl: z.string().url().max(2048).optional()`).
      imageUrl: imageUrl ?? undefined,
      backgroundImageUrl: backgroundImageUrl ?? undefined,
      // Trimmed and omitted when blank by the wrapper, which owns the
      // contract; validate() above has already enforced 1-40 chars.
      sponsorName: sponsorName.trim() || undefined,
      // LOCAL-2: both or neither. No town picked means neither key is sent,
      // whatever the distance select happens to read.
      // INVITE-2: the key is left out unless ticked. The engine refuses it
      // alongside a town, and the UI makes the two impossible to combine.
      ...(inviteOnly ? { inviteOnly: true } : {}),
      ...(localTown && !inviteOnly
        ? { localToCityId: localTown.cityId, localRadiusKm: radiusFromLabel(localRadiusLabel) }
        : {}),
      ...(isTeamCompetition
        ? {
            teams: toTeamInputs(teamDrafts),
            minTeamSize: Number(minTeamSize),
            maxTeamSize: Number(maxTeamSize),
          }
        : {}),
    });
    setSubmitting(false);

    if (outcome.status === "failure") {
      const refusedIndex = refusedTeamNameIndex(outcome.failure);
      const refused = refusedIndex === null ? undefined : teamDrafts[refusedIndex];
      if (refused) setRefusedTeam({ key: refused.key, name: refused.name });
      if (isTeamSizeRefusal(outcome.failure)) setRefusedSizes({ min: minTeamSize, max: maxTeamSize });
      setPageError(createCompetitionFailureMessage(outcome.failure));
      return;
    }

    // The dashboard is the one place a freshly created competition is
    // guaranteed to show up, even before the engine's onCompetitionWritten
    // trigger has derived status/dates (CreatedCompetitions.tsx already
    // renders a "Setting up…" badge for exactly that transient state).
    //
    // INVITE-2: an invite-only competition cannot be joined without a link,
    // so the organiser goes straight to its page, where the invite panel is
    // the first thing shown. Falls back to the dashboard if the callable did
    // not return an id. Team competitions are always invite only, so they go
    // there too, for their team links.
    router.push(inviteOnly && outcome.competitionId ? `/competitions/${outcome.competitionId}` : "/dashboard");
  }

  return (
    <div className="rounded-3xl border border-border bg-card p-6 sm:p-8">
      {pageError ? <ErrorBanner message={pageError} /> : null}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <TextField
          label="Competition name"
          value={name}
          onChange={(value) => setName(value.slice(0, NAME_MAX_LENGTH))}
          error={fieldErrors.name}
          helperText={`${name.length}/${NAME_MAX_LENGTH}`}
          disabled={submitting}
          required
          maxLength={NAME_MAX_LENGTH}
          placeholder="Marketing team step-off"
        />

        {isTeamsEnabled() ? (
          <CompetitionFormatField value={format} onChange={setFormat} disabled={submitting} />
        ) : null}
        {isTeamCompetition ? (
          <>
            <TeamSizeFields
              min={minTeamSize}
              max={maxTeamSize}
              onMinChange={setMinTeamSize}
              onMaxChange={setMaxTeamSize}
              errors={teamSizeErrors}
              disabled={submitting}
            />
            <TeamsEditor
              drafts={teamDrafts}
              onChange={setTeamDrafts}
              errors={teamErrors}
              countError={fieldErrors.teamCount}
              disabled={submitting}
            />
          </>
        ) : null}

        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Starts"
            type="datetime-local"
            value={startTimeValue}
            onChange={setStartTimeValue}
            error={fieldErrors.startTime}
            disabled={submitting}
            required
          />
          <NumberField
            label="Duration (days)"
            value={durationDaysValue}
            onChange={setDurationDaysValue}
            error={fieldErrors.durationDays}
            disabled={submitting}
            required
            min={1}
            step={1}
          />
        </div>

        <SelectField
          label="Time zone"
          value={timeZone}
          onChange={setTimeZone}
          error={fieldErrors.timeZone}
          helperText="Day boundaries (and who's 'today' leaderboard is who's) are worked out in this zone."
          disabled={submitting}
          required
          options={timeZoneOptions}
        />

        <TextAreaField
          label="Description (optional)"
          value={description}
          onChange={setDescription}
          disabled={submitting}
          placeholder="What's this competition for?"
        />

        {isTeamCompetition ? (
          <div>
            <p className="text-sm font-semibold text-foreground">Sponsor name</p>
            <p className="mt-1 text-xs text-muted-foreground">{TEAMS_NO_SPONSOR_TEXT}</p>
          </div>
        ) : (
          <div>
            <TextField
              label="Sponsor name (optional)"
              value={sponsorName}
              onChange={setSponsorName}
              error={fieldErrors.sponsorName}
              helperText={SPONSOR_NAME_HELP_TEXT}
              disabled={submitting}
              placeholder="Acme Ltd"
            />
            {/* No `maxLength` on the input on purpose: hard-truncating would
                make the 40-char limit unreachable and hide a too-long paste
                instead of telling the admin about it. The count is of the
                TRIMMED value, which is what the contract measures. */}
            <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
              {sponsorName.trim().length}/{SPONSOR_NAME_MAX_LENGTH}
            </p>
          </div>
        )}

        <div>
          <ToggleField
            label="Invite only"
            description={isTeamCompetition ? TEAMS_INVITE_ONLY_TEXT : INVITE_ONLY_HELP_TEXT}
            checked={inviteOnly}
            onChange={(checked) => {
              setInviteOnly(checked);
              if (checked) {
                setLocalTown(null);
                setLocalRadiusLabel(`${DEFAULT_LOCAL_RADIUS_KM} km`);
              }
            }}
            disabled={submitting || isTeamCompetition || localTown !== null}
          />
          {localTown ? (
            <p className="mt-1.5 text-xs text-muted-foreground">{LOCAL_BLOCKS_INVITE_ONLY_TEXT}</p>
          ) : null}
        </div>

        <fieldset
          className="min-w-0 space-y-4 rounded-2xl border border-border p-4"
          disabled={submitting || inviteOnly}
        >
          <legend className="px-1 text-sm font-semibold text-foreground">Local to (optional)</legend>
          <p className="text-xs text-muted-foreground">
            {inviteOnly ? INVITE_ONLY_BLOCKS_LOCAL_TEXT : LOCAL_TO_HELP_TEXT}
          </p>
          <CityPicker
            // Remounts when invite-only flips, so any half-typed search text
            // is cleared along with the (already cleared) picked town.
            key={inviteOnly ? "invite-only" : "open"}
            label="Town"
            value={localTown}
            onChange={(town) => {
              setLocalTown(town);
              // Clearing the town clears both: the distance goes back to its default too.
              if (!town) setLocalRadiusLabel(`${DEFAULT_LOCAL_RADIUS_KM} km`);
            }}
            disabled={submitting || inviteOnly}
          />
          <SelectField
            label="Distance"
            value={localRadiusLabel}
            onChange={setLocalRadiusLabel}
            disabled={submitting || inviteOnly}
            options={RADIUS_LABELS}
          />
        </fieldset>

        <ArtworkUploadField
          kind="tile"
          label="Competition image (optional)"
          helperText={LOGO_UPLOAD_GUIDANCE}
          draftId={draftId}
          value={imageUrl}
          onChange={setImageUrl}
          disabled={submitting}
        />

        <ArtworkUploadField
          kind="banner"
          label="Background image (optional)"
          helperText={BANNER_UPLOAD_GUIDANCE}
          draftId={draftId}
          value={backgroundImageUrl}
          onChange={setBackgroundImageUrl}
          disabled={submitting}
        />

        <ArtworkPreview
          name={name}
          sponsorName={sponsorName}
          imageUrl={imageUrl}
          backgroundImageUrl={backgroundImageUrl}
          startTimeValue={startTimeValue}
          durationDays={Number(durationDaysValue)}
          timeZone={timeZone}
          inviteOnly={inviteOnly}
          localTo={localTown ? { cityName: localTown.name, radiusKm: radiusFromLabel(localRadiusLabel) } : null}
        />

        {/* WEB-CREATE-GUARD (WEB-H5): plain visible text, not a tooltip. Not
            shown for invite only, which is not listed to anyone. */}
        {needsConfirmation ? (
          <div className="rounded-2xl border border-border bg-muted/40 p-4">
            <p className="break-words text-sm font-medium text-foreground">
              {visibilityMode === "local" && localTown
                ? visibilityNoticeLocal(localTown.name, radiusFromLabel(localRadiusLabel))
                : VISIBILITY_NOTICE_EVERYONE}
            </p>

            <label
              htmlFor={confirmCheckboxId}
              className="mt-3 flex min-h-11 items-start gap-3 text-sm text-foreground"
            >
              <input
                id={confirmCheckboxId}
                type="checkbox"
                checked={confirmed}
                onChange={(e) => {
                  setConfirmedMode(e.target.checked ? visibilityMode : null);
                  if (e.target.checked) setFieldErrors((prev) => ({ ...prev, confirm: undefined }));
                }}
                disabled={submitting}
                required
                aria-describedby={fieldErrors.confirm ? confirmErrorId : undefined}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span>{VISIBILITY_CONFIRM_LABEL}</span>
            </label>
            {fieldErrors.confirm ? (
              <FieldError id={confirmErrorId} message={fieldErrors.confirm} live />
            ) : null}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !confirmed}
          className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[rgba(25,47,95,0.15)] bg-brand-gold text-base font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:border-transparent disabled:bg-cta-disabled disabled:text-cta-disabled-foreground"
        >
          {submitting ? (
            <>
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              Creating…
            </>
          ) : (
            "Create competition"
          )}
        </button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Live artwork preview
 * ------------------------------------------------------------------ */

/** `YYYY-MM-DD` from the `datetime-local` value, and that date plus
 * `durationDays - 1` — the same inclusive-day convention the engine's own
 * `startDate`/`endDate` pair uses. Preview-only framing; the engine
 * derives the real values and this never sends them. */
function previewDates(
  startTimeValue: string,
  durationDays: number,
): { startDate: string | null; endDate: string | null } {
  const startDate = /^\d{4}-\d{2}-\d{2}/.test(startTimeValue) ? startTimeValue.slice(0, 10) : null;
  if (!startDate || !Number.isInteger(durationDays) || durationDays <= 0) {
    return { startDate, endDate: null };
  }
  const [year, month, day] = startDate.split("-").map(Number);
  const end = new Date(year, month - 1, day + durationDays - 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    startDate,
    endDate: `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`,
  };
}

/**
 * Shows the uploaded artwork through `CompetitionHero` — the SAME
 * component `/competitions/[id]` renders, not a lookalike. That is the
 * whole point: a preview built from its own markup drifts from the real
 * page the first time either changes, and then it is confidently wrong
 * about the one thing an admin is using it to decide.
 *
 * Two frames, phone width and wide-screen width. The banner is the
 * approved single 3:1 format (`BANNER_ASPECT` in
 * `src/lib/competitionArtwork.ts`), so in both frames it renders as a 3:1
 * strip, exactly what players see on the list card, with the round logo
 * straddling its bottom-left corner as in the app. Only the width, and so
 * the strip's size, differs between frames.
 *
 * `aria-hidden` on the frames, deliberately and narrowly: they are a
 * purely visual rendering of an image, they contain a duplicate `<h1>`
 * and a duplicate copy of the form's own values, and a screen reader user
 * gets nothing from either that the upload field's own status text does
 * not already say. The heading below the preview stays in the
 * accessibility tree.
 */
function ArtworkPreview({
  name,
  sponsorName,
  imageUrl,
  backgroundImageUrl,
  startTimeValue,
  durationDays,
  timeZone,
  localTo,
  inviteOnly,
}: {
  name: string;
  sponsorName: string;
  imageUrl: string | null;
  backgroundImageUrl: string | null;
  startTimeValue: string;
  durationDays: number;
  timeZone: string;
  localTo: { cityName: string; radiusKm: number } | null;
  inviteOnly: boolean;
}) {
  if (!imageUrl && !backgroundImageUrl) return null;

  const { startDate, endDate } = previewDates(startTimeValue, durationDays);
  const competition = {
    name: name.trim() || "Untitled competition",
    // While the sponsor name is invalid (over 40 characters, or control
    // characters) the preview behaves as if it were blank: the over-long
    // "Sponsored by …" line is not rendered until the value is valid again.
    sponsorName: validateSponsorName(sponsorName) === null ? sponsorName.trim() || null : null,
    imageUrl,
    backgroundImageUrl,
    localTo,
    inviteOnly,
    // Anything created here starts in the future, so `scheduled` is what
    // the engine's own onCompetitionWritten trigger will derive.
    status: "scheduled" as const,
    startDate,
    endDate,
    durationDays: Number.isInteger(durationDays) && durationDays > 0 ? durationDays : null,
    timeZone,
  };

  return (
    <div className="rounded-2xl border border-border bg-muted/40 p-4">
      <p className="text-sm font-semibold text-foreground">Preview</p>
      <p className="mt-1 text-xs text-muted-foreground">
        How this looks on the competition page. The banner is shown at 3:1, the same shape players
        see on the list card, with the round logo over its bottom-left corner.
      </p>

      <div className="mt-3 space-y-4" aria-hidden="true">
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            On a phone
          </p>
          <div className="max-w-full overflow-x-auto">
            <div className="w-[390px] overflow-hidden rounded-xl border border-border">
              <CompetitionHero competition={competition} size="phone" />
              <div className="h-6 bg-background" />
            </div>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            On a wide screen
          </p>
          <div className="overflow-hidden rounded-xl border border-border">
            <CompetitionHero competition={competition} size="desktop" />
            <div className="h-6 bg-background" />
          </div>
        </div>
      </div>
    </div>
  );
}
