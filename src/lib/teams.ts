import { isDayOneOfActiveCompetition } from "./competitionDates";
import type { CompetitionStatus } from "./competitions";

/**
 * Team competitions (WEB-TEAMS-PORTAL-1). Everything here follows the engine's
 * Teams v1 client contract; the engine re-checks all of it.
 */

/** OFF unless the variable is exactly "true". `NEXT_PUBLIC_*` values are fixed
 * at build time, so changing it needs a new build. */
export function isTeamsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_TEAMS_ENABLED === "true";
}

export const MIN_TEAMS = 2;
/** The engine's default. It is configurable there, so the engine's own
 * `too-many-teams` refusal still has to be handled. */
export const MAX_TEAMS = 20;
export const TEAM_NAME_MAX_LENGTH = 30;

/** The engine's default bounds for `minTeamSize` and `maxTeamSize`. They are
 * configurable there, so its `bad-team-size` refusal still has to be handled. */
export const TEAM_SIZE_LOWEST = 3;
export const TEAM_SIZE_HIGHEST = 50;
/** What the create form starts with, from the approved design. */
export const DEFAULT_MIN_TEAM_SIZE = 5;
export const DEFAULT_MAX_TEAM_SIZE = 10;
/** The engine's default for `teamRules.warnBelow`. */
const DEFAULT_WARN_BELOW = 5;

/** The swatches on the approved design. */
export const TEAM_SWATCHES = [
  { name: "Green", value: "#1F7A46" },
  { name: "Gold", value: "#F8A92F" },
  { name: "Coral", value: "#D14451" },
  { name: "Blue", value: "#2F6FBF" },
  { name: "Teal", value: "#0E7C7C" },
  { name: "Magenta", value: "#A8307A" },
  { name: "Navy", value: "#192F5F" },
  { name: "Slate", value: "#5B6B8F" },
] as const;

const FALLBACK_COLOUR = "#5B6B8F";

/* ---------------------------- Create form ---------------------------- */

export interface TeamDraft {
  /** Stable row key for React and for errors. Never sent. */
  key: number;
  name: string;
  colour: string;
}

export interface TeamInput {
  name: string;
  colour: string;
}

/** The first swatch no team uses yet; past eight teams the colours repeat. */
export function nextTeamColour(drafts: readonly TeamDraft[]): string {
  const unused = TEAM_SWATCHES.find((s) => !drafts.some((d) => d.colour === s.value));
  return (unused ?? TEAM_SWATCHES[drafts.length % TEAM_SWATCHES.length]).value;
}

export function initialTeamDrafts(): TeamDraft[] {
  return [
    { key: 1, name: "", colour: TEAM_SWATCHES[0].value },
    { key: 2, name: "", colour: TEAM_SWATCHES[1].value },
  ];
}

/** Trimmed length in characters, counted as the engine counts them: an emoji is
 * one, although `String.length` says two. */
export function teamNameLength(name: string): number {
  return Array.from(name.trim()).length;
}

/** The engine's `createInvite` limit, measured with `String.length`. */
const INVITE_LABEL_MAX_LENGTH = 40;

/** The team name as an invite label. A valid name full of emoji can be over the
 * label limit, so it is cut between characters. */
export function teamInviteLabel(name: string): string {
  let label = "";
  for (const character of name) {
    if (label.length + character.length > INVITE_LABEL_MAX_LENGTH) break;
    label += character;
  }
  return label;
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/;

/** One message per bad row, by row key. Names are checked trimmed, as sent. */
export function validateTeamDrafts(drafts: readonly TeamDraft[]): Record<number, string> {
  const errors: Record<number, string> = {};
  const seen = new Set<string>();
  for (const draft of drafts) {
    const name = draft.name.trim();
    const folded = name.toLowerCase();
    if (!name) {
      errors[draft.key] = "Give this team a name.";
    } else if (teamNameLength(name) > TEAM_NAME_MAX_LENGTH) {
      errors[draft.key] = `Keep the team name to ${TEAM_NAME_MAX_LENGTH} characters or fewer.`;
    } else if (CONTROL_CHARACTERS.test(name)) {
      errors[draft.key] = "Use plain text only for the team name.";
    } else if (seen.has(folded)) {
      errors[draft.key] =
        "Another team already has this name. Capital letters don't count as different.";
    } else if (!HEX_COLOUR.test(draft.colour)) {
      errors[draft.key] = "Choose a colour for this team.";
    }
    if (name) seen.add(folded);
  }
  return errors;
}

export function teamCountError(count: number): string | null {
  if (count < MIN_TEAMS) return `Add at least ${MIN_TEAMS} teams.`;
  if (count > MAX_TEAMS) return `You can have up to ${MAX_TEAMS} teams.`;
  return null;
}

export interface TeamSizeErrors {
  min?: string;
  max?: string;
}

/** Checks the two size fields as typed. An empty result means both can be sent. */
export function validateTeamSizes(min: string, max: string): TeamSizeErrors {
  const inBounds = (value: string) => {
    const size = Number(value);
    // Digits only: `Number` alone also takes "1e1", "0x10" and "5.0".
    return /^\d+$/.test(value) && size >= TEAM_SIZE_LOWEST && size <= TEAM_SIZE_HIGHEST;
  };
  const outOfBounds = `Enter a whole number from ${TEAM_SIZE_LOWEST} to ${TEAM_SIZE_HIGHEST}.`;
  const errors: TeamSizeErrors = {};
  if (!inBounds(min)) errors.min = outOfBounds;
  if (!inBounds(max)) errors.max = outOfBounds;
  if (!errors.min && !errors.max && Number(min) > Number(max)) {
    errors.max = "The biggest team can't be smaller than the smallest team.";
  }
  return errors;
}

/** `"5 to 10"`, or `"5"` when both are the same. */
export function teamSizeRange(min: number, max: number): string {
  return min === max ? `${min}` : `${min} to ${max}`;
}

export function toTeamInputs(drafts: readonly TeamDraft[]): TeamInput[] {
  return drafts.map(({ name, colour }) => ({ name: name.trim(), colour }));
}

/* ------------------------ Competition document ------------------------ */

export interface CompetitionTeam {
  id: string;
  name: string;
  colour: string;
}

/** `null` means an individual competition. The order is the organiser's. */
export function parseTeams(value: unknown): CompetitionTeam[] | null {
  if (!Array.isArray(value)) return null;
  const teams: CompetitionTeam[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const { id, name, colour } = item as Record<string, unknown>;
    if (typeof id !== "string" || id === "") continue;
    teams.push({
      id,
      name: typeof name === "string" && name.trim() ? name.trim() : "Unnamed team",
      colour: typeof colour === "string" && HEX_COLOUR.test(colour) ? colour : FALLBACK_COLOUR,
    });
  }
  return teams.length > 0 ? teams : null;
}

/** Joined count by team id. A missing or malformed count stays missing, so the
 * page can say it is unknown instead of showing a made-up 0. */
export function parseTeamSizes(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, number] => Number.isInteger(entry[1]) && (entry[1] as number) >= 0,
    ),
  );
}

export interface TeamSizeRules {
  minSize: number | null;
  maxSize: number | null;
  /** Advice only: a team with fewer players than this is worth a warning. */
  warnBelow: number;
}

export function parseTeamSizeRules(value: unknown): TeamSizeRules {
  const rules = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const positive = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : null);
  return {
    minSize: positive(rules.minSize),
    maxSize: positive(rules.maxSize),
    warnBelow: positive(rules.warnBelow) ?? DEFAULT_WARN_BELOW,
  };
}

/** Teams accept players before the start and on day 1 in the competition's own
 * time zone, then lock. */
export function areTeamsLocked(
  competition: { status: CompetitionStatus | null; startDate: string | null; timeZone: string | null },
  now: Date = new Date(),
): boolean {
  const { status, startDate, timeZone } = competition;
  if (status === "finalising" || status === "finished") return true;
  return status === "active" && !isDayOneOfActiveCompetition(startDate, timeZone, now);
}

export interface TeamImbalance {
  biggest: { name: string; size: number };
  smallest: { name: string; size: number };
}

/** Teams are uneven when the biggest and smallest differ by MORE than 2.
 * Unknown sizes give no hint. */
export function findTeamImbalance(
  teams: readonly CompetitionTeam[],
  sizes: Readonly<Record<string, number>>,
): TeamImbalance | null {
  if (teams.length < 2 || teams.some((t) => sizes[t.id] === undefined)) return null;
  const sized = teams.map((t) => ({ name: t.name, size: sizes[t.id] }));
  const biggest = sized.reduce((a, b) => (b.size > a.size ? b : a));
  const smallest = sized.reduce((a, b) => (b.size < a.size ? b : a));
  return biggest.size - smallest.size > 2 ? { biggest, smallest } : null;
}
