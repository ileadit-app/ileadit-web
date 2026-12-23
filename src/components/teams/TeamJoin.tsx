"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { CTA_CLASSES, SECONDARY_CTA_CLASSES } from "@/components/invite/InviteStates";
import {
  TEAM_FULL_MESSAGE,
  type CompetitionMembershipFailureReason,
} from "@/lib/competitionMembershipErrors";
import type { InvitePreviewAvailable } from "@/lib/invites";
import {
  isTeamJoinsClosed,
  readInviteTeams,
  type InviteTeams,
  type JoinableTeam,
} from "@/lib/teamJoin";
import { TeamBadge } from "./TeamBadge";

/**
 * Joining a team competition (WEB-TEAMS-JOIN-1, design frame 7), shared by the
 * invite pages and the competition page. The caller makes the call; everything
 * a team refusal changes on screen is handled here.
 */

export interface TeamJoinRefusal {
  reason: CompetitionMembershipFailureReason | null;
  message: string;
}

/** Joins, and resolves to null on success or to the refusal. */
export type JoinTeam = (team: JoinableTeam | null) => Promise<TeamJoinRefusal | null>;

export const TEAM_LINK_FULL_MESSAGE =
  "This team is full. Ask whoever sent the link for another team's link.";
export const ALL_TEAMS_FULL_MESSAGE =
  "Every team is full, so nobody else can join this competition.";

// A 30-character team name must be able to wrap inside the button.
const wrap = (classes: string) =>
  `${classes.replace("h-12 ", "min-h-12 ")} mx-auto py-2 text-center [overflow-wrap:anywhere]`;
const PRIMARY = wrap(CTA_CLASSES);
const SECONDARY = `${wrap(SECONDARY_CTA_CLASSES)} disabled:cursor-not-allowed disabled:opacity-60`;

function joinedLine(team: JoinableTeam): string | null {
  if (team.full) return team.members === null ? "Full" : `Full, ${team.members} joined`;
  return team.members === null ? null : `${team.members} joined`;
}

function ErrorLine({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" className="mt-3 text-center text-sm text-coral-text">
      {children}
    </p>
  ) : null;
}

/** `refusal`: the engine just said no. Otherwise it is simply how the page is. */
function Notice({ children, refusal = false }: { children: string; refusal?: boolean }) {
  return (
    <p role={refusal ? "alert" : "status"} className="w-full rounded-2xl bg-muted p-4 text-center text-sm text-foreground">
      {children}
    </p>
  );
}

export const TEAMS_LOCKED_NOTE =
  "Teams are locked now, so you'll play for yourself in this competition.";

/** Signed in, joining after day 1: said above the ordinary Join button. */
export function TeamsLockedNotice() {
  return <Notice>{TEAMS_LOCKED_NOTE}</Notice>;
}

function TeamPanel({ team }: { team: JoinableTeam }) {
  const line = joinedLine(team);
  return (
    <div className="mt-4 flex flex-col items-center rounded-3xl bg-brand-navy p-6 text-center text-white">
      <TeamBadge team={team} size="lg" />
      <p className="mt-3 max-w-full text-xl font-extrabold [overflow-wrap:anywhere]">{team.name}</p>
      {line ? <p className="mt-1 text-sm text-white/85">{line}</p> : null}
    </div>
  );
}

const HEADING =
  "text-center text-xl font-extrabold text-foreground outline-none [overflow-wrap:anywhere]";

export function TeamJoin({ teams, onJoin }: { teams: InviteTeams; onJoin: JoinTeam }) {
  const [closedMessage, setClosedMessage] = useState<string | null>(null);

  const join: JoinTeam = async (team) => {
    const refusal = await onJoin(team);
    // Nothing on this page can succeed once teams lock: take the controls away.
    if (refusal?.reason === "team-joins-closed") setClosedMessage(refusal.message);
    return refusal;
  };

  if (closedMessage) return <Notice refusal>{closedMessage}</Notice>;
  return teams.kind === "assigned" ? (
    <AssignedTeam team={teams.team} onJoin={join} />
  ) : (
    <TeamPicker teams={teams.teams} onJoin={join} />
  );
}

/** The invite is for one team: there is nothing to choose. */
function AssignedTeam({ team, onJoin }: { team: JoinableTeam | null; onJoin: JoinTeam }) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<TeamJoinRefusal | null>(null);
  const full = team?.full === true || refusal?.reason === "team-full";

  async function handleJoin() {
    setPending(true);
    setRefusal(null);
    const result = await onJoin(team);
    setPending(false);
    setRefusal(result);
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <h2 className={HEADING}>
        {full && team ? team.name : `You're joining ${team?.name ?? "a team"}`}
      </h2>
      {team ? (
        <TeamPanel team={{ ...team, full }} />
      ) : (
        <p className="mt-2 text-center text-sm text-muted-foreground">Reload to see your team.</p>
      )}
      {full ? (
        <div className="mt-4">
          <Notice refusal={refusal !== null}>{TEAM_LINK_FULL_MESSAGE}</Notice>
        </div>
      ) : (
        <>
          <p className="mt-4 flex items-start justify-center gap-2 text-left text-sm text-muted-foreground">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Teams lock after day 1, so you can&apos;t switch later.
          </p>
          <div className="mt-4">
            <button type="button" onClick={() => void handleJoin()} disabled={pending} className={PRIMARY}>
              {pending ? "Joining…" : `Join ${team?.name ?? "this team"}`}
            </button>
          </div>
          <ErrorLine>{refusal?.message ?? null}</ErrorLine>
          <p className="mt-3 text-center text-sm text-muted-foreground">
            Not your team? Ask whoever sent this link for the right one.
          </p>
        </>
      )}
    </div>
  );
}

function TeamPicker({ teams, onJoin }: { teams: readonly JoinableTeam[]; onJoin: JoinTeam }) {
  const groupName = useId();
  const [choice, setChoice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Teams the engine told us are full after this page loaded its list. */
  const [foundFull, setFoundFull] = useState<readonly string[]>([]);

  const options = teams.map((t) => (foundFull.includes(t.id) ? { ...t, full: true } : t));
  const chosen = options.find((t) => t.id === choice) ?? null;
  // The list is live on the competition page, so this player's own join can fill
  // the team before the answer arrives: a pending join keeps its confirm step.
  const picked = chosen && (pending || !chosen.full) ? chosen : null;
  if (confirming && chosen && !picked) {
    setConfirming(false);
    setChoice(null);
    setError(TEAM_FULL_MESSAGE);
  }
  const onConfirmStep = confirming && picked !== null;

  // The button that was just pressed is gone after a step change, so move
  // focus to the new step's heading (not on first load).
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef(onConfirmStep);
  useEffect(() => {
    if (lastStep.current === onConfirmStep) return;
    lastStep.current = onConfirmStep;
    headingRef.current?.focus();
  }, [onConfirmStep]);

  async function handleJoin(team: JoinableTeam) {
    setPending(true);
    setError(null);
    const refusal = await onJoin(team);
    setPending(false);
    if (!refusal) return;
    setError(refusal.message);
    if (refusal.reason === "team-full") {
      setFoundFull((ids) => [...ids, team.id]);
      setChoice(null);
      setConfirming(false);
    }
  }

  if (!pending && options.every((t) => t.full)) {
    return <Notice refusal={foundFull.length > 0}>{ALL_TEAMS_FULL_MESSAGE}</Notice>;
  }

  if (onConfirmStep) {
    return (
      <div className="mx-auto w-full max-w-md">
        <h2 ref={headingRef} tabIndex={-1} className={HEADING}>
          You&apos;re joining {picked.name}
        </h2>
        <TeamPanel team={picked} />
        <p className="mt-4 text-center text-sm text-muted-foreground">
          Teams lock after day 1. Check it&apos;s the right one.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleJoin(picked)}
            disabled={pending}
            className={PRIMARY}
          >
            {pending ? "Joining…" : `Yes, join ${picked.name}`}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              setError(null);
            }}
            disabled={pending}
            className={SECONDARY}
          >
            Choose a different team
          </button>
        </div>
        <ErrorLine>{error}</ErrorLine>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <h2 ref={headingRef} tabIndex={-1} className={HEADING}>
        Pick your team
      </h2>
      <p className="mt-1 text-center text-sm text-muted-foreground">
        Choose the one you belong to. Teams lock after day 1.
      </p>
      <ErrorLine>{error}</ErrorLine>
      <fieldset className="relative mt-4 min-w-0 text-left">
        <legend className="sr-only">Teams you can join</legend>
        <div className="flex flex-col gap-2">
          {options.map((team) => {
            const line = joinedLine(team);
            return (
              <label
                key={team.id}
                className={`flex min-h-16 items-center gap-3 rounded-2xl border-2 bg-card p-3 has-[:checked]:border-brand-gold has-[:checked]:shadow-[0_3px_0_0_var(--color-brand-gold)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-navy ${
                  team.full ? "cursor-not-allowed border-dashed border-border" : "cursor-pointer border-border"
                }`}
              >
                <input
                  type="radio"
                  name={groupName}
                  value={team.id}
                  disabled={team.full}
                  checked={picked?.id === team.id}
                  onChange={() => {
                    setChoice(team.id);
                    setConfirming(false);
                    setError(null);
                  }}
                  className="size-5 shrink-0 accent-brand-navy outline-none"
                />
                <TeamBadge team={team} />
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-base font-extrabold leading-tight [overflow-wrap:anywhere] ${
                      team.full ? "text-muted-foreground" : "text-foreground"
                    }`}
                  >
                    {team.name}
                  </span>{" "}
                  {line ? <span className="block text-sm text-muted-foreground">{line}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-4">
        <button
          type="button"
          disabled={picked === null}
          onClick={() => {
            setConfirming(true);
            setError(null);
          }}
          className={PRIMARY}
        >
          {picked ? `Continue with ${picked.name}` : "Choose a team"}
        </button>
      </div>
    </div>
  );
}

function NavyNote({ children }: { children: string }) {
  return (
    <p data-testid="invite-team-note" className="rounded-2xl bg-white/10 p-4 text-center text-[15px] font-bold text-white">
      {children}
    </p>
  );
}

/** The signed-out invite page (navy): what it says about teams, if anything. Never joins. */
export function InviteTeamNote({ preview }: { preview: InvitePreviewAvailable }) {
  if (isTeamJoinsClosed(preview)) return <NavyNote>{TEAMS_LOCKED_NOTE}</NavyNote>;
  const teams = readInviteTeams(preview);
  if (!teams) return null;
  if (teams.kind === "pick") {
    return <NavyNote>This is a team competition. You&apos;ll pick your team when you join.</NavyNote>;
  }
  return (
    <div data-testid="invite-team-note" className="flex items-center gap-3 rounded-2xl bg-white/10 p-4 text-left text-white">
      {teams.team ? <TeamBadge team={teams.team} /> : null}
      <div className="min-w-0">
        <p className="text-[15px] font-bold [overflow-wrap:anywhere]">
          You&apos;re joining {teams.team?.name ?? "a team"}
        </p>
        {teams.team?.full ? <p className="mt-1 text-sm text-white/90">{TEAM_LINK_FULL_MESSAGE}</p> : null}
      </div>
    </div>
  );
}
