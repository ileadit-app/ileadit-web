"use client";

import { useCallback, useEffect, useState } from "react";
import { Info, Lock, Plus, QrCode } from "lucide-react";
import { ErrorBanner } from "@/components/auth/formFields";
import { SECONDARY_BUTTON_LIGHT_CLASSNAME } from "@/components/ui/buttonStyles";
import type { CompetitionDetailDoc } from "@/lib/competitionDetail";
import {
  buildInviteUrl,
  createInvite,
  inviteCallableFailureMessage,
  isInvitesClosedFailure,
  previewInvite,
  type InviteSummary,
} from "@/lib/invites";
import { areTeamsLocked, findTeamImbalance, teamInviteLabel, type CompetitionTeam } from "@/lib/teams";
import { CopyLinkButton, InvitePanelView, InviteRowQr, useInviteList } from "./InvitePanel";

/**
 * Organiser-only: the teams of a team competition, each with its own invite
 * link (WEB-TEAMS-PORTAL-1). Mounted by `CompetitionDetail` for an organiser,
 * behind the teams flag. Same privacy rule as `InvitePanel`: counts only, never
 * who joined, so no player or leaderboard hook belongs here.
 */

type TeamCompetition = Pick<
  CompetitionDetailDoc,
  "id" | "status" | "startDate" | "timeZone" | "teamSizes" | "teamRules"
> & { teams: CompetitionTeam[] };

export function TeamInvitesPanel({ competition }: { competition: TeamCompetition }) {
  // The page can stay open past the lock, so Create checks again and flips this.
  const [lockSeen, setLockSeen] = useState(false);
  const list = useInviteList(competition.id);
  const locked = lockSeen || areTeamsLocked(competition);
  return (
    <div className="space-y-4">
      {locked ? (
        <LockedTeams competition={competition} />
      ) : (
        <OpenTeams competition={competition} list={list} onLocked={() => setLockSeen(true)} />
      )}
      <InvitePanelView competitionId={competition.id} {...list} closed={locked} />
    </div>
  );
}

function LockedTeams({ competition }: { competition: TeamCompetition }) {
  return (
    <TeamsSection>
      <Notice icon={<Lock className="size-5 shrink-0" aria-hidden="true" />} title="Teams are locked">
        Day 1 is over. Names, colours and members can&apos;t change, and invite links are closed.
      </Notice>
      <TeamList competition={competition}>
        {() => (
          <p className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <Lock className="size-4" aria-hidden="true" />
            Invite link closed
          </p>
        )}
      </TeamList>
    </TeamsSection>
  );
}

function OpenTeams({
  competition,
  list: { state, refresh },
  onLocked,
}: {
  competition: TeamCompetition;
  list: ReturnType<typeof useInviteList>;
  onLocked: () => void;
}) {
  const active =
    state.status === "success" ? state.invites.filter((invite) => invite.status === "active") : [];
  const lookup = useInviteTeams(active);
  const imbalance = findTeamImbalance(competition.teams, competition.teamSizes);

  const retry = () => {
    lookup.retry();
    if (state.status === "error") void refresh();
  };

  return (
    <TeamsSection>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Send each team its own link. Anyone who uses it joins that team. Teams lock at the end of day 1.
      </p>
      {imbalance ? (
        <Notice
          icon={<Info className="size-5 shrink-0" aria-hidden="true" />}
          title="Teams differ in size by more than 2"
        >
          {imbalance.biggest.name} has {imbalance.biggest.size} and {imbalance.smallest.name} has{" "}
          {imbalance.smallest.size}. Even teams make a fairer game.
        </Notice>
      ) : null}
      {state.status === "error" || lookup.failed ? (
        <div className="mt-4">
          <ErrorBanner message="We couldn't load all the team links." />
          <button
            type="button"
            onClick={retry}
            className={`${SECONDARY_BUTTON_LIGHT_CLASSNAME} h-11 px-5 text-sm`}
          >
            Try again
          </button>
        </div>
      ) : null}
      <TeamList competition={competition}>
        {(team) => {
          const invite = active.find((i) => lookup.teamOf(i) === team.id);
          if (invite) return <TeamLink team={team} code={invite.code} />;
          // Never offer Create while an unidentified link might be this team's.
          if (state.status === "error" || lookup.failed) {
            return (
              <p className="mt-3 text-sm text-muted-foreground">
                This team&apos;s link isn&apos;t available right now.
              </p>
            );
          }
          if (state.status === "loading" || active.some((i) => lookup.teamOf(i) === undefined)) {
            return (
              <div role="status" className="mt-3 h-11 max-w-xs animate-pulse rounded-full bg-muted">
                <span className="sr-only">Checking for a link…</span>
              </div>
            );
          }
          return (
            <CreateTeamLink
              competition={competition}
              team={team}
              onLocked={onLocked}
              onCreated={(code) => {
                lookup.remember(code, team.id);
                return refresh();
              }}
            />
          );
        }}
      </TeamList>
    </TeamsSection>
  );
}

/**
 * Which team each active invite is for. `teamId` is used if `listInvites`
 * sends it. The contract only promises it on `previewInvite`, so any invite
 * without one is looked up there. `teamOf` answers `undefined` until known and
 * `null` for a general invite.
 */
function useInviteTeams(active: InviteSummary[]) {
  const [known, setKnown] = useState<Record<string, string | null>>({});
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const teamOf = (invite: InviteSummary) => asTeamId(invite.teamId) ?? known[invite.code];
  const unknownCodes = active
    .filter((invite) => teamOf(invite) === undefined)
    .map((invite) => invite.code)
    .join(",");

  useEffect(() => {
    if (!unknownCodes) return;
    let cancelled = false;
    Promise.all(
      unknownCodes.split(",").map(async (code) => ({ code, outcome: await previewInvite(code) })),
    ).then((results) => {
      if (cancelled) return;
      const found: Record<string, string | null> = {};
      for (const { code, outcome } of results) {
        if (outcome.status !== "success") continue;
        found[code] = outcome.result.available ? (asTeamId(outcome.result.teamId) ?? null) : null;
      }
      setKnown((previous) => ({ ...previous, ...found }));
      setFailed(results.some(({ outcome }) => outcome.status === "failure"));
    });
    return () => {
      cancelled = true;
    };
  }, [unknownCodes, attempt]);

  const remember = useCallback(
    (code: string, teamId: string) => setKnown((previous) => ({ ...previous, [code]: teamId })),
    [],
  );
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  // A failure only matters while a link is still unidentified.
  return { teamOf, failed: failed && unknownCodes !== "", remember, retry };
}

function asTeamId(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function CreateTeamLink({
  competition,
  team,
  onCreated,
  onLocked,
}: {
  competition: TeamCompetition;
  team: CompetitionTeam;
  onCreated: (code: string) => Promise<void>;
  onLocked: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async () => {
    if (areTeamsLocked(competition)) {
      onLocked();
      return;
    }
    setPending(true);
    setError(null);
    const outcome = await createInvite({
      competitionId: competition.id,
      teamId: team.id,
      label: teamInviteLabel(team.name),
    });
    if (outcome.status === "success") {
      await onCreated(outcome.result.code);
    } else if (isInvitesClosedFailure(outcome.failure)) {
      onLocked();
      return;
    } else {
      setError(inviteCallableFailureMessage(outcome.failure));
    }
    setPending(false);
  };

  return (
    <div className="mt-3">
      {error ? <ErrorBanner message={error} /> : null}
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={pending}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-brand-gold px-5 text-sm font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:bg-cta-disabled disabled:text-cta-disabled-foreground"
      >
        <Plus className="size-4" aria-hidden="true" />
        {pending ? "Creating…" : "Create invite link"}
        <span className="sr-only"> for {team.name}</span>
      </button>
    </div>
  );
}

function TeamLink({ team, code }: { team: CompetitionTeam; code: string }) {
  const [showQr, setShowQr] = useState(false);
  const url = buildInviteUrl(code);
  return (
    <>
      <p className="mt-2 text-sm text-foreground [overflow-wrap:anywhere]">{url.replace("https://", "")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <CopyLinkButton url={url} teamName={team.name} />
        <button
          type="button"
          onClick={() => setShowQr((v) => !v)}
          className={`${SECONDARY_BUTTON_LIGHT_CLASSNAME} h-11 px-4 text-sm`}
          aria-expanded={showQr}
        >
          <QrCode className="size-4" aria-hidden="true" />
          {showQr ? "Hide QR code" : "Show QR code"}
          <span className="sr-only"> for {team.name}</span>
        </button>
      </div>
      {showQr ? <InviteRowQr code={code} teamName={team.name} /> : null}
    </>
  );
}

/* ----------------------------- Layout ----------------------------- */

function TeamsSection({ children }: { children: React.ReactNode }) {
  return (
    <section
      className="relative rounded-3xl border border-border bg-background p-5 sm:p-6"
      aria-labelledby="teams-panel-heading"
    >
      <h2 id="teams-panel-heading" className="text-xl font-extrabold text-foreground">
        Teams
      </h2>
      {children}
    </section>
  );
}

function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div
      role="note"
      className="mt-4 flex items-start gap-3 rounded-2xl border border-brand-gold bg-brand-gold/10 p-4 text-foreground"
    >
      {icon}
      <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
        <p className="font-bold">{title}</p>
        <p className="mt-0.5">{children}</p>
      </div>
    </div>
  );
}

function TeamList({
  competition,
  children,
}: {
  competition: TeamCompetition;
  children: (team: CompetitionTeam) => React.ReactNode;
}) {
  const { maxSize } = competition.teamRules;
  return (
    <ul role="list" className="mt-4 space-y-3">
      {competition.teams.map((team) => {
        const joined = competition.teamSizes[team.id];
        return (
          <li
            key={team.id}
            data-testid={`team-${team.id}`}
            className="rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="size-4 shrink-0 rounded-full"
                  style={{ backgroundColor: team.colour }}
                  aria-hidden="true"
                />
                <h3 className="min-w-0 text-base font-bold text-foreground [overflow-wrap:anywhere]">
                  {team.name}
                </h3>
              </div>
              <span className="text-sm text-muted-foreground">
                {joined === undefined ? "Joined count not available" : `${joined} joined`}
              </span>
              {joined !== undefined && maxSize !== null && joined >= maxSize ? (
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">
                  Full
                </span>
              ) : null}
            </div>
            {children(team)}
          </li>
        );
      })}
    </ul>
  );
}
