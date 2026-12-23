import { contrastRatio } from "./colorContrast";
import type { InvitePreviewAvailable } from "./invites";
import {
  isTeamsEnabled,
  parseTeams,
  parseTeamSizes,
  type CompetitionTeam,
  type TeamSizeRules,
} from "./teams";

/** Joining a team competition from the website (WEB-TEAMS-JOIN-1). */

export interface JoinableTeam extends CompetitionTeam {
  /** `null` when the count is unknown, so the page never shows a made-up 0. */
  members: number | null;
  full: boolean;
}

export type InviteTeams =
  /** The invite is for one team. `team` is null if its details are missing. `teams`
   * is every team, because someone already in may be on a different one. */
  | { kind: "assigned"; team: JoinableTeam | null; teams: JoinableTeam[] }
  | { kind: "pick"; teams: JoinableTeam[] };

/**
 * After day 1 an invite to a team competition still works, but the player joins
 * without a team (WEB-TEAMS-LATE-INVITE). The engine then sends
 * `teamJoinsClosed: true` and neither `teams` nor `teamId`, and only ever sends
 * it for a team competition, so the field is trusted on its own: asking for
 * teams as well would hide the note from every late joiner. Contract:
 * `docs/teams/CLIENT-CONTRACT-TEAMS.md` in the engine repo. Always false with
 * the flag off.
 */
export function isTeamJoinsClosed(preview: InvitePreviewAvailable): boolean {
  return isTeamsEnabled() && preview.teamJoinsClosed === true;
}

/**
 * What an invite preview says about teams. `null` means "behave exactly as for
 * an individual competition", which is always the answer with the flag off and
 * once teams are closed to new players.
 */
export function readInviteTeams(preview: InvitePreviewAvailable): InviteTeams | null {
  if (!isTeamsEnabled() || isTeamJoinsClosed(preview)) return null;
  const extras = new Map<string, Record<string, unknown>>();
  if (Array.isArray(preview.teams)) {
    for (const item of preview.teams as unknown[]) {
      if (typeof item !== "object" || item === null) continue;
      const raw = item as Record<string, unknown>;
      if (typeof raw.id === "string") extras.set(raw.id, raw);
    }
  }
  const teams = (parseTeams(preview.teams) ?? []).map((team): JoinableTeam => {
    const raw = extras.get(team.id);
    return {
      ...team,
      members: parseTeamSizes({ members: raw?.members }).members ?? null,
      full: raw?.full === true,
    };
  });
  if (typeof preview.teamId === "string" && preview.teamId !== "") {
    return { kind: "assigned", team: teams.find((t) => t.id === preview.teamId) ?? null, teams };
  }
  return teams.length > 0 ? { kind: "pick", teams } : null;
}

/**
 * The team the player is really on. The engine's answer wins: someone already
 * in keeps their own team, whatever they asked for. `null` when that team is
 * not in our list, so the page never names the wrong one.
 */
export function findJoinedTeam(
  teams: readonly JoinableTeam[],
  teamId: string | undefined,
  requested: JoinableTeam | null,
): JoinableTeam | null {
  return teamId ? (teams.find((t) => t.id === teamId) ?? null) : requested;
}

/** The same list built from a competition document. */
export function toJoinableTeams(
  teams: readonly CompetitionTeam[],
  sizes: Readonly<Record<string, number>>,
  rules: Pick<TeamSizeRules, "minSize" | "maxSize">,
): JoinableTeam[] {
  return teams.map((team) => {
    const members = sizes[team.id] ?? null;
    return {
      ...team,
      members,
      full: members !== null && rules.maxSize !== null && members >= rules.maxSize,
    };
  });
}

/** "Sales North" -> "SN", "Finance" -> "FI". */
export function teamInitials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length === 0) return "?";
  const letters =
    words.length > 1
      ? [Array.from(words[0])[0], Array.from(words[1])[0]]
      : Array.from(words[0]).slice(0, 2);
  return letters.join("").toUpperCase();
}

const NAVY = "#192F5F";
const WHITE = "#FFFFFF";

/** Whichever of navy or white is easier to read on the organiser's colour. */
export function teamInk(colour: string): string {
  const on = colour as `#${string}`;
  return contrastRatio(NAVY, on) > contrastRatio(WHITE, on) ? NAVY : WHITE;
}
