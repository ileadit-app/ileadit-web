import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  competitionStage,
  formatLength,
  formatStartDate,
  formatStartDateTime,
  hasCompetitionStarted,
  normalizeCompetition,
  sortNewestFirst,
  STAGE_LABEL,
  fetchAllCompetitions,
} from "./manageCompetitions";
import { useManagedCompetitions } from "./useManagedCompetitions";
import { dateToZonedDateTimeLocalValue, parseDateTimeLocalValue, zonedWallTimeToDate } from "./timeZones";

const getDocsMock = vi.fn();
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  getDocs: (...a: unknown[]) => getDocsMock(...a),
}));
vi.mock("./firebase", () => ({ getFirebaseDb: () => ({}) }));

const ts = (iso: string) => ({ toMillis: () => Date.parse(iso) });
const NOW = new Date("2026-11-30T12:00:00Z");

describe("normalizeCompetition", () => {
  it("reads defensively and never carries a uid, email or step field", () => {
    const c = normalizeCompetition("a", {
      name: "N",
      status: "weird",
      hidden: "true",
      inviteOnly: 1,
      durationDays: "7",
      playerCount: NaN,
      creatorId: "uid-123",
      email: "x@y.z",
      todaySteps: 99,
    });
    expect(c).toMatchObject({ id: "a", name: "N", status: null, hidden: false, inviteOnly: false, durationDays: null, playerCount: null });
    expect(JSON.stringify(c)).not.toMatch(/uid-123|x@y\.z|99/);
  });

  it("only the boolean true counts for hidden and inviteOnly", () => {
    const c = normalizeCompetition("a", { hidden: true, inviteOnly: true, status: "scheduled" });
    expect(c).toMatchObject({ hidden: true, inviteOnly: true, status: "scheduled" });
  });
});

describe("sortNewestFirst", () => {
  it("orders by creation, then start time, then start date; unknown last; stable on ties", () => {
    const list = [
      normalizeCompetition("none", {}),
      normalizeCompetition("date-only", { startDate: "2026-05-01" }),
      normalizeCompetition("created-old", { createdAt: ts("2026-01-01T00:00:00Z") }),
      normalizeCompetition("created-new", { createdAt: ts("2026-09-01T00:00:00Z") }),
      normalizeCompetition("start-time", { startTime: ts("2026-06-01T00:00:00Z") }),
      normalizeCompetition("tie-a", { createdAt: ts("2026-02-01T00:00:00Z") }),
      normalizeCompetition("tie-b", { createdAt: ts("2026-02-01T00:00:00Z") }),
    ];
    expect(sortNewestFirst(list).map((c) => c.id)).toEqual([
      "created-new",
      "start-time",
      "date-only",
      "tie-a",
      "tie-b",
      "created-old",
      "none",
    ]);
  });
});

describe("hasCompetitionStarted / stage", () => {
  it("active, finalising and finished have started; scheduled in the future has not", () => {
    for (const status of ["active", "finalising", "finished"]) {
      expect(hasCompetitionStarted(normalizeCompetition("a", { status }), NOW)).toBe(true);
    }
    expect(hasCompetitionStarted(normalizeCompetition("a", { status: "scheduled", startTime: ts("2027-01-01T00:00:00Z") }), NOW)).toBe(false);
  });

  it("a scheduled competition whose start instant has passed counts as started (status lags)", () => {
    expect(hasCompetitionStarted(normalizeCompetition("a", { status: "scheduled", startTime: ts("2026-11-30T11:59:59Z") }), NOW)).toBe(true);
  });

  it("maps to the three stages; a missing status is Unknown, never guessed", () => {
    expect(STAGE_LABEL[competitionStage(normalizeCompetition("a", { status: "scheduled" }))]).toBe("Not started");
    expect(STAGE_LABEL[competitionStage(normalizeCompetition("a", { status: "active" }))]).toBe("Running");
    expect(STAGE_LABEL[competitionStage(normalizeCompetition("a", { status: "finalising" }))]).toBe("Finished");
    expect(STAGE_LABEL[competitionStage(normalizeCompetition("a", { status: "finished" }))]).toBe("Finished");
    expect(STAGE_LABEL[competitionStage(normalizeCompetition("a", {}))]).toBe("Unknown");
  });
});

describe("formatting", () => {
  it("formats dates and lengths, and says Not set when missing", () => {
    expect(formatStartDate(normalizeCompetition("a", { startDate: "2026-12-12" }))).toBe("12 Dec 2026");
    expect(formatStartDate(normalizeCompetition("a", {}))).toBe("Not set");
    expect(formatLength(1)).toBe("1 day");
    expect(formatLength(14)).toBe("14 days");
    expect(formatLength(null)).toBe("Not set");
    expect(
      formatStartDateTime(normalizeCompetition("a", { startTime: ts("2026-07-01T08:00:00Z"), timeZone: "Europe/London" })),
    ).toBe("1 Jul 2026, 09:00 (Europe/London)");
  });
});

describe("dateToZonedDateTimeLocalValue", () => {
  it("round-trips with zonedWallTimeToDate across a daylight-saving change", () => {
    for (const [iso, zone] of [
      ["2026-07-01T08:00:00Z", "Europe/London"],
      ["2026-12-01T08:00:00Z", "Europe/London"],
      ["2026-03-29T12:00:00Z", "Europe/Paris"],
      ["2026-07-01T08:00:00Z", "America/New_York"],
    ] as const) {
      const date = new Date(iso);
      const local = dateToZonedDateTimeLocalValue(date, zone);
      const parts = parseDateTimeLocalValue(local);
      expect(parts).not.toBeNull();
      expect(zonedWallTimeToDate(parts!, zone).toISOString()).toBe(date.toISOString());
    }
    expect(dateToZonedDateTimeLocalValue(new Date("2026-07-01T08:00:00Z"), "Europe/London")).toBe("2026-07-01T09:00");
  });
});

describe("fetchAllCompetitions / useManagedCompetitions", () => {
  it("reads only competitions and sorts newest first", async () => {
    getDocsMock.mockResolvedValueOnce({
      docs: [
        { id: "old", data: () => ({ createdAt: ts("2026-01-01T00:00:00Z") }) },
        { id: "new", data: () => ({ createdAt: ts("2026-09-01T00:00:00Z") }) },
      ],
    });
    const list = await fetchAllCompetitions();
    expect(list.map((c) => c.id)).toEqual(["new", "old"]);
    expect(getDocsMock.mock.calls[0][0]).toEqual({ path: "competitions" });
  });

  it("a failed read is an error that keeps earlier data, never an empty list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getDocsMock.mockReset();
    getDocsMock.mockResolvedValueOnce({ docs: [{ id: "a", data: () => ({ name: "A" }) }] });
    const { result } = renderHook(() => useManagedCompetitions());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));

    getDocsMock.mockRejectedValueOnce({ code: "unavailable" });
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.competitions?.map((c) => c.id)).toEqual(["a"]);
  });
});
