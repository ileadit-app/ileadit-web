"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart3, Pencil, RefreshCw } from "lucide-react";
import {
  STAGE_LABEL,
  competitionStage,
  formatLength,
  formatStartDate,
  type ManagedCompetition,
} from "@/lib/manageCompetitions";
import { useManagedCompetitions } from "@/lib/useManagedCompetitions";
import { CompetitionEditor } from "./CompetitionEditor";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy";

const CHIP = "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold";

/**
 * The manage-competitions page body. MOUNT ONLY AFTER the strict admin gate has
 * passed: `useManagedCompetitions` reads Firestore as soon as it renders.
 *
 * Shows every competition, newest first. Each row opens the editor, where the
 * name, description and pictures can change, the schedule can change before the
 * start, and the competition can be deleted before the start. Nothing here
 * shows a step figure, a uid or an email.
 */
export function ManageCompetitions() {
  const load = useManagedCompetitions();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const competitions = load.competitions;
  const selected = selectedId && competitions ? (competitions.find((c) => c.id === selectedId) ?? null) : null;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold text-brand-navy sm:text-4xl">Manage competitions</h1>
        <Link href="/admin/usage" className={`${BUTTON} border-border bg-card text-brand-navy hover:border-brand-navy/40`}>
          <BarChart3 className="size-4" aria-hidden="true" />
          Usage numbers
        </Link>
      </div>

      {notice ? (
        <p role="status" className="mt-4 rounded-xl border border-border bg-card p-3 text-sm font-semibold text-brand-navy break-words [overflow-wrap:anywhere]">
          {notice}
        </p>
      ) : null}

      {selectedId && selected ? (
        <div className="mt-6">
          <CompetitionEditor
            key={selected.id}
            competition={selected}
            onBack={() => setSelectedId(null)}
            onChanged={load.reload}
            onDeleted={(name) => {
              setSelectedId(null);
              setNotice(`Deleted “${name}”.`);
              load.reload();
            }}
          />
        </div>
      ) : (
        <>
          {selectedId && !selected && load.status === "ready" ? (
            <p role="status" className="mt-4 rounded-xl border border-border bg-card p-3 text-sm font-semibold text-brand-navy">
              That competition no longer exists. The list is up to date.
            </p>
          ) : null}
          <ListView
            load={load}
            onOpen={(id) => {
              setNotice(null);
              setSelectedId(id);
            }}
          />
        </>
      )}
    </div>
  );
}

function ListView({
  load,
  onOpen,
}: {
  load: ReturnType<typeof useManagedCompetitions>;
  onOpen: (id: string) => void;
}) {
  const { status, competitions } = load;

  return (
    <section className="mt-6" aria-labelledby="all-competitions-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="all-competitions-heading" className="text-lg font-extrabold text-brand-navy">
          All competitions{competitions ? ` (${competitions.length})` : ""}
        </h2>
        <button
          type="button"
          onClick={load.reload}
          disabled={status === "loading"}
          className={`${BUTTON} border-border bg-card text-brand-navy hover:border-brand-navy/40 disabled:opacity-60`}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {status === "error" ? (
        <p role="alert" className="mt-4 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground">
          We couldn&apos;t load the competitions just now.
          {competitions ? " What you see below may be out of date." : ""} Try Refresh.
        </p>
      ) : null}

      {competitions === null ? (
        status === "loading" ? (
          <p role="status" className="mt-4 text-muted-foreground">
            Loading competitions…
          </p>
        ) : null
      ) : competitions.length === 0 ? (
        <p className="mt-4 text-muted-foreground">There are no competitions yet.</p>
      ) : (
        <div className="relative mt-4 overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <caption className="sr-only">Every competition, newest first</caption>
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-4 py-3 font-bold">Name</th>
                <th scope="col" className="px-4 py-3 font-bold">Status</th>
                <th scope="col" className="px-4 py-3 font-bold">Starts</th>
                <th scope="col" className="px-4 py-3 font-bold">Length</th>
                <th scope="col" className="px-4 py-3 text-right font-bold">Members</th>
                <th scope="col" className="px-4 py-3 font-bold">Entry</th>
              </tr>
            </thead>
            <tbody>
              {competitions.map((c) => (
                <Row key={c.id} competition={c} onOpen={onOpen} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Row({ competition: c, onOpen }: { competition: ManagedCompetition; onOpen: (id: string) => void }) {
  const stage = competitionStage(c);
  const name = c.name ?? "Untitled competition";
  return (
    <tr className="border-b border-border last:border-b-0">
      <td className="px-4 py-3 align-top">
        <button
          type="button"
          onClick={() => onOpen(c.id)}
          aria-label={`Edit ${name}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-left font-bold text-brand-navy underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
        >
          <Pencil className="size-4 shrink-0" aria-hidden="true" />
          <span>{name}</span>
        </button>
      </td>
      <td className="px-4 py-3 align-top">
        <div className="flex flex-wrap gap-1.5">
          <span className={`${CHIP} border-border bg-background text-brand-navy`}>{STAGE_LABEL[stage]}</span>
          {c.hidden ? <span className={`${CHIP} border-brand-coral text-coral-text`}>Hidden</span> : null}
        </div>
      </td>
      <td className="whitespace-nowrap px-4 py-3 align-top text-foreground">{formatStartDate(c)}</td>
      <td className="whitespace-nowrap px-4 py-3 align-top text-foreground">{formatLength(c.durationDays)}</td>
      <td className="px-4 py-3 text-right align-top text-foreground">{c.playerCount ?? "Not set"}</td>
      <td className="whitespace-nowrap px-4 py-3 align-top text-foreground">{c.inviteOnly ? "Invite only" : "Open"}</td>
    </tr>
  );
}
