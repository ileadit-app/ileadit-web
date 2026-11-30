"use client";

import { useId, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { ErrorBanner } from "@/components/auth/formFields";
import { deleteCompetition } from "@/lib/deleteCompetition";
import { manageCompetitionFailureMessage } from "@/lib/manageCompetitionErrors";
import type { ManagedCompetition } from "@/lib/manageCompetitions";

export const DELETE_LOCKED_REASON = "A competition that has started can't be deleted.";

/**
 * The delete control for one competition. A competition that has started shows
 * no button, only the reason. Otherwise Delete opens a confirmation that names
 * the competition, says it can't be undone and that members who joined will be
 * removed; nothing is sent until that is confirmed.
 *
 * The engine decides. If it answers `already-started` the competition began
 * after the page loaded: the section locks, the list is refreshed and the
 * reason is shown. Goes through the `deleteCompetition` wrapper only.
 */
export function DeleteCompetitionSection({
  competition,
  started,
  onAlreadyStarted,
  onGone,
  onDeleted,
}: {
  competition: ManagedCompetition;
  started: boolean;
  onAlreadyStarted: () => void;
  /** The engine says it no longer exists: refresh the list. */
  onGone: () => void;
  onDeleted: () => void;
}) {
  const headingId = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = competition.name ?? "this competition";
  const members = competition.playerCount ?? 0;

  async function confirm() {
    setBusy(true);
    setError(null);
    const outcome = await deleteCompetition(competition.id);
    setBusy(false);

    if (outcome.status === "success") {
      onDeleted();
      return;
    }
    setConfirming(false);
    setError(manageCompetitionFailureMessage(outcome.failure, "delete"));
    if (outcome.failure.reason === "already-started") onAlreadyStarted();
    if (outcome.failure.reason === "not-found") onGone();
  }

  return (
    <section aria-labelledby={headingId} className="rounded-3xl border border-border bg-card p-5 sm:p-8">
      <h3 id={headingId} className="text-lg font-extrabold text-brand-navy">
        Delete this competition
      </h3>

      {error ? (
        <div className="mt-3">
          <ErrorBanner message={error} />
        </div>
      ) : null}

      {started ? (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="delete-locked">
          {DELETE_LOCKED_REASON}
        </p>
      ) : confirming ? (
        <div role="alertdialog" aria-labelledby={`${headingId}-q`} aria-describedby={`${headingId}-d`} className="mt-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4">
          <p id={`${headingId}-q`} className="font-bold text-foreground break-words [overflow-wrap:anywhere]">
            Delete &ldquo;{name}&rdquo;?
          </p>
          <p id={`${headingId}-d`} className="mt-1 text-sm text-foreground">
            This can&apos;t be undone.{" "}
            {members > 0
              ? `${members} ${members === 1 ? "member has" : "members have"} joined and will be removed from it.`
              : "Anyone who has joined will be removed from it."}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-coral px-5 text-sm font-bold text-white transition-colors hover:bg-brand-coral/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
              {busy ? "Deleting…" : "Yes, delete it"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-card px-5 text-sm font-bold text-brand-navy transition-colors hover:border-brand-navy/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:opacity-60"
            >
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Only possible before the competition starts. Anyone who has joined will be removed.
          </p>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-brand-coral px-5 text-sm font-bold text-coral-text transition-colors hover:bg-brand-coral/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete competition
          </button>
        </>
      )}
    </section>
  );
}
