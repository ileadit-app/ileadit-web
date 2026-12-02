"use client";

import { useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { ErrorBanner } from "@/components/auth/formFields";
import { NumberField, TextAreaField, TextField } from "@/components/forms/fields";
import { ArtworkUploadField } from "@/components/competitions/ArtworkUploadField";
import { deleteCompetitionArtwork } from "@/lib/artworkUpload";
import { BANNER_UPLOAD_GUIDANCE, LOGO_UPLOAD_GUIDANCE } from "@/lib/competitionArtwork";
import {
  DURATION_OUT_OF_RANGE_MESSAGE,
  START_TIME_IN_PAST_MESSAGE,
  isDurationDaysInRange,
  isStartTimeInPast,
} from "@/lib/competitionScheduleRules";
import { DEFAULT_COMPETITION_ZONE } from "@/lib/competitionDates";
import {
  formatLength,
  formatStartDateTime,
  hasCompetitionStarted,
  type ManagedCompetition,
} from "@/lib/manageCompetitions";
import {
  manageCompetitionFailureMessage,
  manageCompetitionFieldMessage,
} from "@/lib/manageCompetitionErrors";
import { dateToZonedDateTimeLocalValue, isValidTimeZone, parseDateTimeLocalValue, zonedWallTimeToDate } from "@/lib/timeZones";
import { updateCompetitionDetails, type UpdateCompetitionDetailsInput } from "@/lib/updateCompetitionDetails";
import { DeleteCompetitionSection } from "./DeleteCompetitionSection";

const NAME_MAX_LENGTH = 80;
const DESCRIPTION_MAX_LENGTH = 2000; // engine: z.string().max(2000)

export const SCHEDULE_LOCKED_REASON =
  "Start date and length can't be changed once a competition has started.";

interface Values {
  name: string;
  description: string;
  imageUrl: string | null;
  backgroundImageUrl: string | null;
  /** `<input type="datetime-local">` value, wall time in the competition's zone. */
  startValue: string;
  durationValue: string;
}

interface FieldErrors {
  name?: string;
  description?: string;
  startTime?: string;
  durationDays?: string;
}

function zoneOf(c: ManagedCompetition): string {
  return c.timeZone && isValidTimeZone(c.timeZone) ? c.timeZone : DEFAULT_COMPETITION_ZONE;
}

function initialValues(c: ManagedCompetition): Values {
  return {
    name: c.name ?? "",
    description: c.description ?? "",
    imageUrl: c.imageUrl,
    backgroundImageUrl: c.backgroundImageUrl,
    startValue: c.startTimeMs === null ? "" : dateToZonedDateTimeLocalValue(new Date(c.startTimeMs), zoneOf(c)),
    durationValue: c.durationDays === null ? "" : String(c.durationDays),
  };
}

/**
 * Builds the callable input from what changed. Only changed fields are
 * included; the schedule pair is only ever considered while it is unlocked.
 * Returns validation errors instead when a changed value is not acceptable.
 */
export function buildChanges(args: {
  competitionId: string;
  baseline: Values;
  current: Values;
  scheduleLocked: boolean;
  timeZone: string;
  now: Date;
}): { input: UpdateCompetitionDetailsInput | null; errors: FieldErrors } {
  const { baseline, current, scheduleLocked, timeZone, now } = args;
  const errors: FieldErrors = {};
  const input: UpdateCompetitionDetailsInput = { competitionId: args.competitionId };
  let any = false;

  const name = current.name.trim();
  if (name !== baseline.name.trim()) {
    if (!name) errors.name = "Give the competition a name.";
    else if (name.length > NAME_MAX_LENGTH) errors.name = `Keep it under ${NAME_MAX_LENGTH} characters.`;
    else {
      input.name = name;
      any = true;
    }
  }

  const description = current.description.trim();
  if (description !== baseline.description.trim()) {
    if (description.length > DESCRIPTION_MAX_LENGTH) {
      errors.description = `Keep it under ${DESCRIPTION_MAX_LENGTH} characters.`;
    } else {
      input.description = description; // "" clears it
      any = true;
    }
  }

  if (current.imageUrl !== baseline.imageUrl) {
    input.imageUrl = current.imageUrl; // null removes it
    any = true;
  }
  if (current.backgroundImageUrl !== baseline.backgroundImageUrl) {
    input.backgroundImageUrl = current.backgroundImageUrl;
    any = true;
  }

  if (!scheduleLocked) {
    if (current.startValue !== baseline.startValue) {
      const parts = parseDateTimeLocalValue(current.startValue);
      if (!parts) {
        errors.startTime = "Choose when this competition starts.";
      } else {
        const instant = zonedWallTimeToDate(parts, timeZone);
        if (isStartTimeInPast(instant, now)) errors.startTime = START_TIME_IN_PAST_MESSAGE;
        else {
          input.startTime = instant;
          any = true;
        }
      }
    }
    if (current.durationValue !== baseline.durationValue) {
      const days = Number(current.durationValue);
      if (current.durationValue.trim() === "" || !isDurationDaysInRange(days)) {
        errors.durationDays = DURATION_OUT_OF_RANGE_MESSAGE;
      } else {
        input.durationDays = days;
        any = true;
      }
    }
  }

  return { input: any ? input : null, errors };
}

/**
 * Edit form for one competition. MOUNTED ONLY inside the strict admin gate.
 *
 * - Sends only the fields that changed (see `buildChanges`).
 * - The start date and length are editable only while the competition has not
 *   started. Otherwise they render as read-only text with the reason. The
 *   engine is the authority: if it answers `already-started` the editor locks
 *   them too and asks the list to refresh.
 * - Every engine refusal is shown in plain words, next to the field it names.
 * - Nothing here writes Firestore. Saving goes through `updateCompetitionDetails`.
 */
export function CompetitionEditor({
  competition,
  onBack,
  onChanged,
  onDeleted,
}: {
  competition: ManagedCompetition;
  onBack: () => void;
  /** Called after a save, or when the engine says the list is stale. */
  onChanged: () => void;
  onDeleted: (name: string) => void;
}) {
  const timeZone = zoneOf(competition);
  const [baseline, setBaseline] = useState<Values>(() => initialValues(competition));
  const [values, setValues] = useState<Values>(baseline);
  const [engineSaysStarted, setEngineSaysStarted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pageError, setPageError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  // Storage paths of pictures this session replaced or removed. They are only
  // deleted once a save succeeds: the superseded object may be the picture the
  // competition is showing right now, and a failed save or leaving the page
  // must leave that live picture alone.
  const supersededPathsRef = useRef<Set<string>>(new Set());

  const started = engineSaysStarted || hasCompetitionStarted(competition, new Date());
  const displayName = competition.name ?? "this competition";

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setSaved(false);
  }

  function rememberSuperseded(path: string) {
    supersededPathsRef.current.add(path);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPageError(null);
    setSaved(false);

    // Decided again here, at the moment of saving, not from the last render:
    // the start can pass while the form sits open, and a schedule edited
    // before then must not be sent after it.
    const now = new Date();
    const lockedNow = engineSaysStarted || hasCompetitionStarted(competition, now);
    const scheduleEditDropped =
      lockedNow && (values.startValue !== baseline.startValue || values.durationValue !== baseline.durationValue);
    if (scheduleEditDropped) {
      setValues((v) => ({ ...v, startValue: baseline.startValue, durationValue: baseline.durationValue }));
    }

    const { input, errors } = buildChanges({
      competitionId: competition.id,
      baseline,
      current: values,
      scheduleLocked: lockedNow,
      timeZone,
      now,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    if (!input) {
      setPageError(
        scheduleEditDropped
          ? `${SCHEDULE_LOCKED_REASON} Nothing was saved.`
          : "There's nothing to save yet. Change something first.",
      );
      return;
    }

    // Only pictures superseded BEFORE this save was clicked are this save's to
    // delete: their replacement (or removal) is in `input`. One that becomes
    // superseded while the save is in flight (an upload finishing meanwhile)
    // is still the stored picture until a later save carries its replacement.
    const supersededAtClick = [...supersededPathsRef.current];

    setSaving(true);
    const outcome = await updateCompetitionDetails(input);
    setSaving(false);

    if (outcome.status === "success") {
      // Remember what is now stored, so a second save sends only what changes
      // after this one, even before the refreshed list arrives.
      setBaseline({
        ...values,
        ...(scheduleEditDropped ? { startValue: baseline.startValue, durationValue: baseline.durationValue } : {}),
        name: values.name.trim(),
        description: values.description.trim(),
      });
      setValues((v) => ({ ...v, name: v.name.trim(), description: v.description.trim() }));
      setSaved(true);
      if (scheduleEditDropped) {
        setPageError(`${SCHEDULE_LOCKED_REASON} Your other changes were saved; the start date and length were left as they were.`);
      }
      onChanged();
      for (const path of supersededAtClick) {
        supersededPathsRef.current.delete(path);
        void deleteCompetitionArtwork(path);
      }
      return;
    }

    const failure = outcome.failure;
    const inline = manageCompetitionFieldMessage(failure);
    if (inline && failure.field) {
      setFieldErrors({ [failure.field]: inline });
    }
    if (failure.reason === "already-started") {
      // It started since this page loaded. Lock the schedule and put those two
      // fields back to what is stored, so nothing misleading is left on show.
      setEngineSaysStarted(true);
      setValues((v) => ({ ...v, startValue: baseline.startValue, durationValue: baseline.durationValue }));
      onChanged();
    }
    if (failure.reason === "not-found") onChanged();
    // A field-specific refusal shows inline; everything else gets the banner.
    if (!(inline && failure.field)) setPageError(manageCompetitionFailureMessage(failure, "save"));
  }

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-bold text-brand-navy transition-colors hover:border-brand-navy/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to the list
      </button>

      <div className="rounded-3xl border border-border bg-card p-5 sm:p-8">
        <h2 className="text-2xl font-extrabold text-brand-navy break-words [overflow-wrap:anywhere]">Edit {displayName}</h2>

        {pageError ? (
          <div className="mt-4">
            <ErrorBanner message={pageError} />
          </div>
        ) : null}
        {saved ? (
          <p role="status" className="mt-4 rounded-xl border border-border bg-background p-3 text-sm font-semibold text-brand-navy">
            Saved.
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5" noValidate>
          <TextField
            label="Competition name"
            value={values.name}
            onChange={(v) => set("name", v.slice(0, NAME_MAX_LENGTH))}
            error={fieldErrors.name}
            helperText={`${values.name.length}/${NAME_MAX_LENGTH}`}
            disabled={saving}
            maxLength={NAME_MAX_LENGTH}
          />

          <TextAreaField
            label="Description"
            value={values.description}
            onChange={(v) => set("description", v.slice(0, DESCRIPTION_MAX_LENGTH))}
            error={fieldErrors.description}
            helperText="Leave it empty to remove the description."
            disabled={saving}
            rows={4}
          />

          <ArtworkUploadField
            kind="tile"
            label="Competition image"
            helperText={LOGO_UPLOAD_GUIDANCE}
            draftId={competition.id}
            value={values.imageUrl}
            onChange={(url) => set("imageUrl", url)}
            onSuperseded={rememberSuperseded}
            disabled={saving}
          />

          <ArtworkUploadField
            kind="banner"
            label="Background image"
            helperText={BANNER_UPLOAD_GUIDANCE}
            draftId={competition.id}
            value={values.backgroundImageUrl}
            onChange={(url) => set("backgroundImageUrl", url)}
            onSuperseded={rememberSuperseded}
            disabled={saving}
          />

          {started ? (
            <div className="rounded-xl border border-border bg-background p-4" data-testid="schedule-locked">
              <p className="text-sm font-semibold text-foreground">Start date and length</p>
              <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Starts</dt>
                  <dd className="font-semibold text-foreground">{formatStartDateTime(competition)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Length</dt>
                  <dd className="font-semibold text-foreground">{formatLength(competition.durationDays)}</dd>
                </div>
              </dl>
              <p className="mt-2 text-xs text-muted-foreground">{SCHEDULE_LOCKED_REASON}</p>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label="Starts"
                type="datetime-local"
                value={values.startValue}
                onChange={(v) => set("startValue", v)}
                error={fieldErrors.startTime}
                helperText={`In the competition's own time zone (${timeZone}).`}
                disabled={saving}
              />
              <NumberField
                label="Length (days)"
                value={values.durationValue}
                onChange={(v) => set("durationValue", v)}
                error={fieldErrors.durationDays}
                disabled={saving}
                min={1}
                step={1}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[rgba(25,47,95,0.15)] bg-brand-gold text-base font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:border-transparent disabled:bg-cta-disabled disabled:text-cta-disabled-foreground"
          >
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {saving ? "Saving…" : "Save changes"}
          </button>
        </form>
      </div>

      <DeleteCompetitionSection
        competition={competition}
        started={started}
        onAlreadyStarted={() => {
          setEngineSaysStarted(true);
          onChanged();
        }}
        onGone={() => onChanged()}
        onDeleted={() => onDeleted(displayName)}
      />
    </div>
  );
}
