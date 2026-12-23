"use client";

import { useEffect, useId, useRef } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FieldError } from "@/components/auth/formFields";
import { NumberField, TextField } from "@/components/forms/fields";
import { SECONDARY_BUTTON_LIGHT_CLASSNAME } from "@/components/ui/buttonStyles";
import {
  MAX_TEAMS,
  MIN_TEAMS,
  TEAM_NAME_MAX_LENGTH,
  TEAM_SIZE_HIGHEST,
  TEAM_SIZE_LOWEST,
  TEAM_SWATCHES,
  nextTeamColour,
  teamNameLength,
  teamSizeRange,
  validateTeamSizes,
  type TeamDraft,
  type TeamSizeErrors,
} from "@/lib/teams";

export type CompetitionFormat = "individual" | "teams";

const FORMAT_OPTIONS: { value: CompetitionFormat; label: string; description: string }[] = [
  { value: "individual", label: "Individual", description: "Everyone plays for themselves." },
  { value: "teams", label: "Teams", description: "Players join a team and score points for it." },
];

export function CompetitionFormatField({
  value,
  onChange,
  disabled,
}: {
  value: CompetitionFormat;
  onChange: (value: CompetitionFormat) => void;
  disabled?: boolean;
}) {
  const groupName = useId();
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="text-sm font-semibold text-foreground">Who competes?</legend>
      <div className="mt-1.5 grid gap-3 sm:grid-cols-2">
        {FORMAT_OPTIONS.map((option) => (
          <label
            key={option.value}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-border p-4 has-checked:border-brand-navy has-checked:bg-muted/40 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-navy"
          >
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              aria-describedby={`${groupName}-${option.value}`}
              aria-label={option.label}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span>
              <span className="block text-sm font-semibold text-foreground">{option.label}</span>
              <span id={`${groupName}-${option.value}`} className="mt-0.5 block text-xs text-muted-foreground">
                {option.description}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The smallest and biggest team, as typed. Like the teams themselves, these are
 * fixed once the competition is created. */
export function TeamSizeFields({
  min,
  max,
  onMinChange,
  onMaxChange,
  errors,
  disabled,
}: {
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
  errors: TeamSizeErrors;
  disabled?: boolean;
}) {
  const valid = Object.keys(validateTeamSizes(min, max)).length === 0;
  const helpId = useId();
  const shared = { min: TEAM_SIZE_LOWEST, max: TEAM_SIZE_HIGHEST, disabled, required: true, describedBy: helpId };
  return (
    <fieldset className="min-w-0 space-y-4 rounded-2xl border border-border p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold text-foreground">Team size</legend>
      <div className="grid grid-cols-2 gap-4 sm:max-w-sm">
        <NumberField label="Smallest team" value={min} onChange={onMinChange} error={errors.min} {...shared} />
        <NumberField label="Biggest team" value={max} onChange={onMaxChange} error={errors.max} {...shared} />
      </div>
      <p id={helpId} className="text-xs text-muted-foreground">
        {valid ? `Teams are ${teamSizeRange(Number(min), Number(max))} players. ` : null}
        A team below the smallest size isn&apos;t ranked. A team at the biggest size is full.
      </p>
    </fieldset>
  );
}

/** The team list on the create form. Teams are fixed once the competition is
 * created, so this is the only place they are ever edited. */
export function TeamsEditor({
  drafts,
  onChange,
  errors,
  countError,
  disabled,
}: {
  drafts: TeamDraft[];
  onChange: (drafts: TeamDraft[]) => void;
  /** By `TeamDraft.key`. */
  errors: Record<number, string>;
  countError?: string;
  disabled?: boolean;
}) {
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const focusKey = useRef<number | null>(null);
  const countErrorId = useId();

  // Adding or removing a team moves focus to a name field, so a keyboard user
  // is never left on a button that has gone.
  useEffect(() => {
    if (focusKey.current === null) return;
    inputs.current.get(focusKey.current)?.focus();
    focusKey.current = null;
  }, [drafts]);

  function addTeam() {
    const key = Math.max(0, ...drafts.map((d) => d.key)) + 1;
    focusKey.current = key;
    onChange([...drafts, { key, name: "", colour: nextTeamColour(drafts) }]);
  }

  function removeTeam(index: number) {
    const rest = drafts.filter((_, i) => i !== index);
    focusKey.current = rest[Math.min(index, rest.length - 1)].key;
    onChange(rest);
  }

  function update(key: number, change: Partial<TeamDraft>) {
    onChange(drafts.map((d) => (d.key === key ? { ...d, ...change } : d)));
  }

  return (
    <fieldset className="min-w-0 space-y-4 rounded-2xl border border-border p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-semibold text-foreground">
        Teams ({drafts.length} of {MAX_TEAMS})
      </legend>
      <p className="text-xs text-muted-foreground">
        You can&apos;t change the teams after you create the competition. Each team gets its own
        invite link. Team competitions can&apos;t have a prize.
      </p>

      <ul role="list" className="space-y-3">
        {drafts.map((draft, index) => (
          <TeamRow
            key={draft.key}
            draft={draft}
            number={index + 1}
            error={errors[draft.key]}
            disabled={disabled}
            inputRef={(element) => {
              if (element) inputs.current.set(draft.key, element);
              else inputs.current.delete(draft.key);
            }}
            onChange={(change) => update(draft.key, change)}
            onRemove={drafts.length > MIN_TEAMS ? () => removeTeam(index) : null}
          />
        ))}
      </ul>

      {countError ? <FieldError id={countErrorId} message={countError} live /> : null}

      <button
        type="button"
        onClick={addTeam}
        disabled={disabled || drafts.length >= MAX_TEAMS}
        className={`${SECONDARY_BUTTON_LIGHT_CLASSNAME} h-11 px-5 text-sm`}
      >
        <Plus className="size-4" aria-hidden="true" />
        Add a team
      </button>
      {drafts.length >= MAX_TEAMS ? (
        <p className="text-xs text-muted-foreground">That&apos;s the most teams you can have.</p>
      ) : null}
    </fieldset>
  );
}

function TeamRow({
  draft,
  number,
  error,
  disabled,
  inputRef,
  onChange,
  onRemove,
}: {
  draft: TeamDraft;
  number: number;
  error?: string;
  disabled?: boolean;
  inputRef: React.Ref<HTMLInputElement>;
  onChange: (change: Partial<TeamDraft>) => void;
  onRemove: (() => void) | null;
}) {
  const colourName = useId();
  const chosen = TEAM_SWATCHES.find((s) => s.value === draft.colour);

  return (
    <li className="rounded-2xl border border-border bg-background p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {/* No maxLength: a long paste gets a message, not a silent cut. */}
          <TextField
            label={`Team ${number} name`}
            value={draft.name}
            onChange={(name) => onChange({ name })}
            error={error}
            helperText={`${teamNameLength(draft.name)}/${TEAM_NAME_MAX_LENGTH}`}
            disabled={disabled}
            required
            inputRef={inputRef}
          />
        </div>
        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`Remove team ${number}`}
            className="mt-7 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
          >
            <Trash2 className="size-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <fieldset className="mt-3 min-w-0">
        <legend className="text-sm font-semibold text-foreground">
          <span className="sr-only">Team {number} </span>Colour
          {chosen ? <span className="font-normal text-muted-foreground">: {chosen.name}</span> : null}
        </legend>
        <div className="mt-1 grid w-fit grid-cols-4 sm:grid-cols-8">
          {TEAM_SWATCHES.map((swatch) => (
            <label
              key={swatch.value}
              className="relative flex size-11 cursor-pointer items-center justify-center"
            >
              <input
                type="radio"
                name={colourName}
                value={swatch.value}
                checked={draft.colour === swatch.value}
                onChange={() => onChange({ colour: swatch.value })}
                aria-label={swatch.name}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="block size-7 rounded-full border border-muted-foreground outline-offset-2 outline-brand-navy peer-checked:outline-2 peer-focus-visible:outline-4"
                style={{ backgroundColor: swatch.value }}
              />
            </label>
          ))}
        </div>
      </fieldset>
    </li>
  );
}
