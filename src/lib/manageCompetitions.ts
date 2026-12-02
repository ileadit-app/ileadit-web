import { collection, getDocs } from "firebase/firestore";
import { getFirebaseDb } from "./firebase";
import type { CompetitionStatus } from "./competitions";

// The ONLY Firestore read of the admin competitions page (WEB-MANAGE-COMPS-1):
//
//   competitions/*   (every document, one-shot, reduced to the fields below)
//
// Reads only. Every change goes through an engine callable
// (`updateCompetitionDetails`, `deleteCompetition`), never a Firestore write.
// Call `fetchAllCompetitions` only once the strict admin gate has passed
// (`useStrictAdmin() === "allowed"`).
//
// What is deliberately NOT carried across: `creatorId` (a uid), and anything
// under `users/**` or `players/**`. The list shows a member COUNT
// (`playerCount`) and nothing about who the members are, so no step figure,
// uid or email can reach the page.

const KNOWN_STATUSES: readonly CompetitionStatus[] = ["scheduled", "active", "finalising", "finished"];

export interface ManagedCompetition {
  id: string;
  name: string | null;
  description: string | null;
  imageUrl: string | null;
  backgroundImageUrl: string | null;
  status: CompetitionStatus | null;
  /** Engine moderation flag (`hidden: true`). Only the boolean `true` counts. */
  hidden: boolean;
  /** Only the boolean `true` counts, matching `competitionDetail.ts`. */
  inviteOnly: boolean;
  /** `YYYY-MM-DD` in the competition's own calendar, engine-derived. */
  startDate: string | null;
  /** The real start instant (`startTime` Timestamp), epoch ms. */
  startTimeMs: number | null;
  createdAtMs: number | null;
  durationDays: number | null;
  playerCount: number | null;
  timeZone: string | null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asMillis(value: unknown): number | null {
  if (typeof value === "object" && value !== null && "toMillis" in value) {
    const fn = (value as { toMillis: unknown }).toMillis;
    if (typeof fn === "function") {
      const ms = (fn as () => unknown).call(value);
      return typeof ms === "number" && Number.isFinite(ms) ? ms : null;
    }
  }
  return null;
}

export function normalizeCompetition(id: string, data: Record<string, unknown>): ManagedCompetition {
  return {
    id,
    name: asString(data.name),
    description: asString(data.description),
    imageUrl: asString(data.imageUrl),
    backgroundImageUrl: asString(data.backgroundImageUrl),
    status:
      typeof data.status === "string" && (KNOWN_STATUSES as readonly string[]).includes(data.status)
        ? (data.status as CompetitionStatus)
        : null,
    hidden: data.hidden === true,
    inviteOnly: data.inviteOnly === true,
    startDate: asString(data.startDate),
    startTimeMs: asMillis(data.startTime),
    createdAtMs: asMillis(data.createdAt),
    durationDays:
      typeof data.durationDays === "number" && Number.isFinite(data.durationDays) ? data.durationDays : null,
    playerCount:
      typeof data.playerCount === "number" && Number.isFinite(data.playerCount) ? data.playerCount : null,
    timeZone: asString(data.timeZone),
  };
}

/** Newest first: by creation time, falling back to start time, then to the
 * start date. Documents with none of them sort last. Stable for equal keys. */
export function sortNewestFirst(list: readonly ManagedCompetition[]): ManagedCompetition[] {
  const key = (c: ManagedCompetition): number => {
    if (c.createdAtMs !== null) return c.createdAtMs;
    if (c.startTimeMs !== null) return c.startTimeMs;
    if (c.startDate) {
      const parsed = Date.parse(`${c.startDate}T00:00:00Z`);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Number.NEGATIVE_INFINITY;
  };
  return list
    .map((c, index) => ({ c, index, k: key(c) }))
    .sort((a, b) => (b.k === a.k ? a.index - b.index : b.k > a.k ? 1 : -1))
    .map((entry) => entry.c);
}

export async function fetchAllCompetitions(): Promise<ManagedCompetition[]> {
  const snap = await getDocs(collection(getFirebaseDb(), "competitions"));
  return sortNewestFirst(snap.docs.map((d) => normalizeCompetition(d.id, d.data() as Record<string, unknown>)));
}

/**
 * Has this competition started? The engine is the authority (it answers
 * `already-started`); this only decides what the page offers. The engine's
 * `status` is derived by a scheduled job and can lag, so a competition counts
 * as started when EITHER its status says so OR its start instant has passed.
 * Both errors are cautious: the page then withholds the schedule fields and the
 * delete button rather than offering something the engine would refuse.
 */
export function hasCompetitionStarted(c: ManagedCompetition, now: Date): boolean {
  if (c.status === "active" || c.status === "finalising" || c.status === "finished") return true;
  return c.startTimeMs !== null && c.startTimeMs <= now.getTime();
}

export type CompetitionStage = "not-started" | "running" | "finished" | "unknown";

export const STAGE_LABEL: Record<CompetitionStage, string> = {
  "not-started": "Not started",
  running: "Running",
  finished: "Finished",
  unknown: "Unknown",
};

/** `finalising` (over, results being settled) reads as Finished. A missing
 * status stays Unknown rather than being guessed into a real stage. */
export function competitionStage(c: ManagedCompetition): CompetitionStage {
  switch (c.status) {
    case "scheduled":
      return "not-started";
    case "active":
      return "running";
    case "finalising":
    case "finished":
      return "finished";
    default:
      return "unknown";
  }
}

/** "12 Dec 2026" for the list. Prefers the engine's own calendar date. */
export function formatStartDate(c: ManagedCompetition): string {
  if (c.startDate) {
    const parsed = new Date(`${c.startDate}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(parsed);
    }
  }
  if (c.startTimeMs !== null) {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: c.timeZone ?? "Europe/London",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(c.startTimeMs));
  }
  return "Not set";
}

/** "12 Dec 2026, 09:00" in the competition's own zone, for the read-only view. */
export function formatStartDateTime(c: ManagedCompetition): string {
  if (c.startTimeMs === null) return formatStartDate(c);
  const zone = c.timeZone ?? "Europe/London";
  return `${new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(c.startTimeMs))} (${zone})`;
}

export function formatLength(days: number | null): string {
  if (days === null) return "Not set";
  return days === 1 ? "1 day" : `${days} days`;
}
