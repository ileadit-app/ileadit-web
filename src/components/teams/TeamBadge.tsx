import { teamInitials, teamInk } from "@/lib/teamJoin";
import type { CompetitionTeam } from "@/lib/teams";

const SIZES = {
  sm: "size-9 rounded-xl text-xs",
  lg: "size-20 rounded-2xl border-b-4 border-black/20 text-2xl",
} as const;

/** A team's initials on its own colour. Decorative: the name is always beside it. */
export function TeamBadge({
  team,
  size = "sm",
}: {
  team: Pick<CompetitionTeam, "name" | "colour">;
  size?: keyof typeof SIZES;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center font-extrabold tracking-wide ${SIZES[size]}`}
      style={{ backgroundColor: team.colour, color: teamInk(team.colour) }}
    >
      {teamInitials(team.name)}
    </span>
  );
}
