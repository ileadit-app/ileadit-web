"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAllCompetitions, type ManagedCompetition } from "./manageCompetitions";

export type ManagedCompetitionsLoad =
  | { status: "loading"; competitions: ManagedCompetition[] | null }
  | { status: "error"; competitions: ManagedCompetition[] | null }
  | { status: "ready"; competitions: ManagedCompetition[] };

/**
 * Loads every competition once, and again on `reload`. MOUNT ONLY AFTER the
 * strict admin gate has passed: the first thing this hook does is read
 * Firestore.
 *
 * Earlier data stays available while a reload is in flight or has failed, so
 * the page never flashes empty. A failed read is `status: "error"`, never an
 * empty list: "no competitions" and "could not read them" are different
 * messages. No synchronous setState in the effect body.
 */
export function useManagedCompetitions(): ManagedCompetitionsLoad & { reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    attempt: number;
    competitions: ManagedCompetition[] | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAllCompetitions()
      .then((competitions) => {
        if (!cancelled) setResult({ attempt, competitions, failed: false });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const code = (error as { code?: unknown } | null)?.code;
        console.error("[useManagedCompetitions] read failed:", typeof code === "string" ? code : "unknown");
        setResult((previous) => ({ attempt, competitions: previous?.competitions ?? null, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const competitions = result?.competitions ?? null;

  if (!result || result.attempt !== attempt) return { status: "loading", competitions, reload };
  if (result.failed || !result.competitions) return { status: "error", competitions, reload };
  return { status: "ready", competitions: result.competitions, reload };
}
