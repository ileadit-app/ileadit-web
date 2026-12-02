import { describe, expect, it, vi, beforeEach } from "vitest";
import { buildUpdatePayload, updateCompetitionDetails } from "./updateCompetitionDetails";
import { deleteCompetition } from "./deleteCompetition";
import {
  manageCompetitionFailureMessage,
  manageCompetitionFieldMessage,
  toManageCompetitionFailure,
} from "./manageCompetitionErrors";

/**
 * Wrapper and error-mapping tests. `httpsCallable` is the callable boundary
 * (the engine branch is not deployed); `getFunctionsClient` is stubbed only to
 * skip Firebase init. The wrappers and the mapping run for real.
 */

const callableSpy = vi.fn();
vi.mock("firebase/functions", () => ({
  httpsCallable: (_c: unknown, name: string) => (payload: unknown) => callableSpy(name, payload),
}));
vi.mock("./functions", () => ({ getFunctionsClient: () => ({}) }));

const err = (code: string, details?: unknown, message = "m") => ({ code: `functions/${code}`, message, details });

beforeEach(() => {
  callableSpy.mockReset();
});

/** The failure reason of an outcome, or the status when it succeeded. */
function reasonOf(outcome: { status: string; failure?: { reason: string } }): string {
  return outcome.status === "failure" ? (outcome.failure?.reason ?? "none") : outcome.status;
}

describe("buildUpdatePayload", () => {
  it("omits every key that was not passed (undefined never reaches the wire)", () => {
    const payload = buildUpdatePayload({ competitionId: "c", name: "N", description: undefined, imageUrl: undefined });
    expect(payload).toEqual({ competitionId: "c", name: "N" });
    expect(Object.keys(payload!)).toEqual(["competitionId", "name"]);
  });

  it("keeps null for the two image fields and an empty description", () => {
    expect(buildUpdatePayload({ competitionId: "c", imageUrl: null, backgroundImageUrl: null, description: "" })).toEqual({
      competitionId: "c",
      imageUrl: null,
      backgroundImageUrl: null,
      description: "",
    });
  });

  it("sends startTime as an ISO string and durationDays as given", () => {
    expect(
      buildUpdatePayload({ competitionId: "c", startTime: new Date("2099-01-02T03:04:05Z"), durationDays: 5 }),
    ).toEqual({ competitionId: "c", startTime: "2099-01-02T03:04:05.000Z", durationDays: 5 });
  });

  it("nothing but the id is no payload", () => {
    expect(buildUpdatePayload({ competitionId: "c" })).toBeNull();
  });
});

describe("updateCompetitionDetails", () => {
  it("success", async () => {
    callableSpy.mockResolvedValue({ data: { ok: true } });
    expect(await updateCompetitionDetails({ competitionId: "c", name: "N" })).toEqual({ status: "success" });
    expect(callableSpy).toHaveBeenCalledWith("updateCompetitionDetails", { competitionId: "c", name: "N" });
  });

  it("nothing to change fails without calling the engine", async () => {
    const outcome = await updateCompetitionDetails({ competitionId: "c" });
    expect(reasonOf(outcome)).toBe("nothing-to-change");
    expect(callableSpy).not.toHaveBeenCalled();
  });

  it("returns a typed failure instead of throwing", async () => {
    callableSpy.mockRejectedValue(err("failed-precondition", { reason: "already-started" }));
    expect(reasonOf(await updateCompetitionDetails({ competitionId: "c", durationDays: 3 }))).toBe("already-started");
  });
});

describe("deleteCompetition", () => {
  it("success only when the reply says deleted: true", async () => {
    callableSpy.mockResolvedValue({ data: { deleted: true } });
    expect(await deleteCompetition("c")).toEqual({ status: "success" });
    expect(callableSpy).toHaveBeenCalledWith("deleteCompetition", { competitionId: "c" });

    for (const data of [{}, { deleted: "true" }, { deleted: false }, null]) {
      callableSpy.mockResolvedValue({ data });
      expect(reasonOf(await deleteCompetition("c"))).toBe("unknown");
    }
  });

  it("maps refusals", async () => {
    callableSpy.mockRejectedValue(err("failed-precondition", { reason: "already-started" }));
    expect(reasonOf(await deleteCompetition("c"))).toBe("already-started");
    callableSpy.mockRejectedValue(err("not-found"));
    expect(reasonOf(await deleteCompetition("c"))).toBe("not-found");
  });
});

describe("toManageCompetitionFailure", () => {
  it("reads details.reason first", () => {
    expect(toManageCompetitionFailure(err("failed-precondition", { reason: "already-started" }, "unavailable"))).toMatchObject({ reason: "already-started" });
    expect(toManageCompetitionFailure(err("failed-precondition", { reason: "unavailable" }, "already-started"))).toMatchObject({ reason: "unavailable" });
    expect(toManageCompetitionFailure(err("failed-precondition", { reason: "members-overlap" }, "already-started"))).toMatchObject({ reason: "members-overlap", field: null });
    expect(toManageCompetitionFailure(err("failed-precondition", { reason: "has-challenges" }, "already-started"))).toMatchObject({ reason: "has-challenges", field: null });
    expect(toManageCompetitionFailure(err("permission-denied", { reason: "not-authorized" }))).toMatchObject({ reason: "not-authorized" });
    expect(toManageCompetitionFailure(err("not-found"))).toMatchObject({ reason: "not-found" });
    expect(toManageCompetitionFailure(err("unauthenticated"))).toMatchObject({ reason: "unauthenticated" });
  });

  it("name-not-allowed carries the field it names, only name or description", () => {
    expect(toManageCompetitionFailure(err("invalid-argument", { reason: "name-not-allowed", field: "name" }))).toMatchObject({ reason: "name-not-allowed", field: "name" });
    expect(toManageCompetitionFailure(err("invalid-argument", { reason: "name-not-allowed", field: "description" }))).toMatchObject({ field: "description" });
    expect(toManageCompetitionFailure(err("invalid-argument", { reason: "name-not-allowed", field: "other" }))).toMatchObject({ field: null });
  });

  it("start and length refusals are recognised by a light message check; anything else is generic", () => {
    expect(toManageCompetitionFailure(err("invalid-argument", undefined, "startTime is in the past"))).toMatchObject({ field: "startTime" });
    expect(toManageCompetitionFailure(err("invalid-argument", undefined, "durationDays too big"))).toMatchObject({ field: "durationDays" });
    expect(toManageCompetitionFailure(err("invalid-argument", undefined, "bad"))).toMatchObject({ reason: "invalid-argument", field: null });
  });

  it("a failed-precondition with no known reason, and a non-functions error, are unknown", () => {
    expect(toManageCompetitionFailure(err("failed-precondition"))).toMatchObject({ reason: "unknown" });
    expect(toManageCompetitionFailure(new Error("x"))).toMatchObject({ reason: "unknown", code: null });
  });
});

describe("copy", () => {
  it("never shows raw codes, reasons or engine messages", () => {
    const failures = [
      toManageCompetitionFailure(err("failed-precondition", { reason: "already-started" }, "ENGINE-TEXT")),
      toManageCompetitionFailure(err("permission-denied", { reason: "not-authorized" }, "ENGINE-TEXT")),
      toManageCompetitionFailure(err("invalid-argument", { reason: "name-not-allowed", field: "name" }, "ENGINE-TEXT")),
      toManageCompetitionFailure(err("internal", undefined, "ENGINE-TEXT")),
      toManageCompetitionFailure(err("failed-precondition", { reason: "members-overlap" }, "ENGINE-TEXT")),
      toManageCompetitionFailure(err("failed-precondition", { reason: "has-challenges" }, "ENGINE-TEXT")),
    ];
    for (const failure of failures) {
      for (const action of ["save", "delete"] as const) {
        const text = manageCompetitionFailureMessage(failure, action) + (manageCompetitionFieldMessage(failure) ?? "");
        expect(text).not.toMatch(/ENGINE-TEXT|functions\/|already-started|not-authorized|name-not-allowed|members-overlap|has-challenges/);
      }
    }
  });

  it("has-challenges says the competition can't be deleted, and members-overlap that nothing was saved", () => {
    const challenges = toManageCompetitionFailure(err("failed-precondition", { reason: "has-challenges" }));
    expect(manageCompetitionFailureMessage(challenges, "delete")).toBe(
      "This competition has challenges in progress, so it can't be deleted.",
    );
    const overlap = toManageCompetitionFailure(err("failed-precondition", { reason: "members-overlap" }));
    expect(manageCompetitionFailureMessage(overlap, "save")).toBe(
      "Some members are in another competition at those dates. Your changes weren't saved. Pick a start date and length that don't clash.",
    );
  });

  it("delete and save say different things for already-started", () => {
    const f = toManageCompetitionFailure(err("failed-precondition", { reason: "already-started" }));
    expect(manageCompetitionFailureMessage(f, "delete")).toContain("can't be deleted");
    expect(manageCompetitionFailureMessage(f, "save")).toContain("weren't saved");
  });
});
