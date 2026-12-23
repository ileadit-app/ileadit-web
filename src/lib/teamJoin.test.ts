import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FunctionsError } from "firebase/functions";
import { acceptInvite, acceptInviteFailureMessage, type InvitePreviewAvailable } from "./invites";
import { joinCompetition } from "./joinCompetition";
import { competitionMembershipFailureMessage } from "./competitionMembershipErrors";
import { contrastRatio } from "./colorContrast";
import { isTeamJoinsClosed, readInviteTeams, teamInitials, teamInk, toJoinableTeams } from "./teamJoin";
import { TEAM_SWATCHES } from "./teams";

/** Only the callable boundary is mocked; the wrappers and their mapping are real. */
const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => call }));
vi.mock("./functions", () => ({ getFunctionsClient: () => ({}) }));

const sales = { id: "t1", name: "Sales North", colour: "#1F7A46", members: 9, full: false };
const ops = { id: "t2", name: "Operations", colour: "#F8A92F", members: 10, full: true };

function preview(extra: Partial<InvitePreviewAvailable>): InvitePreviewAvailable {
  return {
    available: true,
    competitionId: "c1",
    competitionName: "Spring Sprint",
    description: null,
    startDate: "2027-01-04",
    endDate: "2027-01-10",
    durationDays: 7,
    status: "scheduled",
    dayNumber: null,
    playerCount: 19,
    ...extra,
  };
}

function refusal(code: string, reason: string, message = "engine words") {
  return Object.assign(new Error(message), {
    code: `functions/${code}`,
    details: { reason },
  }) as unknown as FunctionsError;
}

beforeEach(() => {
  call.mockReset();
  vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("readInviteTeams", () => {
  it("offers a choice when the invite names no team", () => {
    expect(readInviteTeams(preview({ teams: [sales, ops] }))).toEqual({
      kind: "pick",
      teams: [sales, ops],
    });
  });

  it("gives the invite's own team when it names one", () => {
    expect(readInviteTeams(preview({ teams: [sales, ops], teamId: "t2" }))).toEqual({
      kind: "assigned",
      team: ops,
      teams: [sales, ops],
    });
  });

  it("stays assigned when the named team's details are missing", () => {
    expect(readInviteTeams(preview({ teams: [sales], teamId: "gone" }))).toEqual({
      kind: "assigned",
      team: null,
      teams: [sales],
    });
  });

  it("never invents a count, and only trusts a real `full: true`", () => {
    const teams = [{ id: "a", name: "A", colour: "#1F7A46", members: "4", full: "yes" }, null];
    expect(readInviteTeams(preview({ teams }))).toEqual({
      kind: "pick",
      teams: [{ id: "a", name: "A", colour: "#1F7A46", members: null, full: false }],
    });
  });

  it("is null for an individual competition, and always null with the flag off", () => {
    expect(readInviteTeams(preview({}))).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    expect(readInviteTeams(preview({ teams: [sales], teamId: "t1" }))).toBeNull();
  });
});

describe("teamJoinsClosed", () => {
  // What the engine sends after day 1: no `teams` and no `teamId`.
  const closed = preview({ teamJoinsClosed: true });

  it("is closed on the field alone, as the engine sends no teams or team", () => {
    expect(isTeamJoinsClosed(closed)).toBe(true);
    expect(readInviteTeams(closed)).toBeNull();
  });

  it.each([[false], [undefined], ["true"], [1], [null]])("%s is not closed", (teamJoinsClosed) => {
    const open = preview({ teams: [sales, ops], teamJoinsClosed });
    expect(isTeamJoinsClosed(open)).toBe(false);
    expect(readInviteTeams(open)?.kind).toBe("pick");
  });

  it("leaves no team to choose or join, even if the preview names some", () => {
    const named = preview({ teams: [sales, ops], teamId: "t1", teamJoinsClosed: true });
    expect(isTeamJoinsClosed(named)).toBe(true);
    expect(readInviteTeams(named)).toBeNull();
  });

  it("is not closed for an individual competition, which never has the field", () => {
    expect(isTeamJoinsClosed(preview({ status: "active", dayNumber: 3 }))).toBe(false);
  });

  it("is ignored with the flag off", () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    expect(isTeamJoinsClosed(closed)).toBe(false);
    expect(readInviteTeams(closed)).toBeNull();
  });
});

describe("toJoinableTeams", () => {
  const teams = [sales, ops].map(({ id, name, colour }) => ({ id, name, colour }));
  it("marks a team full at the maximum, not below it or when the size is unknown", () => {
    const rules = { minSize: 3, maxSize: 10 };
    expect(toJoinableTeams(teams, { t1: 9, t2: 10 }, rules).map((t) => t.full)).toEqual([false, true]);
    expect(toJoinableTeams(teams, { t2: 10 }, rules)[0]).toMatchObject({ members: null, full: false });
    expect(toJoinableTeams(teams, { t2: 10 }, { minSize: null, maxSize: null })[1].full).toBe(false);
  });
});

describe("team badge", () => {
  it("shortens names", () => {
    expect(["Sales North", "Finance", "R&D", "élan", "!!!"].map(teamInitials)).toEqual([
      "SN",
      "FI",
      "RD",
      "ÉL",
      "?",
    ]);
  });
  it("is readable on every colour an organiser can pick", () => {
    for (const { value } of TEAM_SWATCHES) {
      expect(contrastRatio(teamInk(value) as "#", value)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("what is sent", () => {
  it("sends teamId when chosen and leaves the key out otherwise", async () => {
    call.mockResolvedValue({ data: {} });
    await acceptInvite("K7M4-PQX2", "t1");
    await acceptInvite("K7M4-PQX2");
    await joinCompetition("c1", "t1");
    await joinCompetition("c1");
    expect(call.mock.calls.map(([payload]) => payload)).toStrictEqual([
      { code: "K7M4PQX2", teamId: "t1" },
      { code: "K7M4PQX2" },
      { competitionId: "c1", teamId: "t1" },
      { competitionId: "c1" },
    ]);
  });
});

describe("team refusals, by details.reason", () => {
  const cases: [string, string, RegExp][] = [
    ["failed-precondition", "team-required", /^Choose a team to join this competition\./],
    ["failed-precondition", "team-unknown", /^We couldn't find that team/],
    ["resource-exhausted", "team-full", /^That team is full\. Choose another team\.$/],
    ["failed-precondition", "team-joins-closed", /^Teams are locked, so nobody else can join\./],
  ];

  it.each(cases)("%s / %s reads the same from both callables", async (code, reason, words) => {
    // The engine's own joins-closed message also matches the older "not joinable" case.
    call.mockRejectedValue(refusal(code, reason, "competition is not open for joining"));

    const accepted = await acceptInvite("K7M4PQX2", "t1");
    if (accepted.status !== "failure") throw new Error("expected a failure");
    expect(accepted.failure).toMatchObject({ kind: "join-refused", failure: { reason } });
    expect(acceptInviteFailureMessage(accepted.failure)).toMatch(words);

    const joined = await joinCompetition("c1", "t1");
    if (joined.status !== "failure") throw new Error("expected a failure");
    expect(joined.failure.reason).toBe(reason);
    expect(competitionMembershipFailureMessage(joined.failure, "join")).toMatch(words);
  });

  // `competition_full` is the engine's own spelling.
  const capacity: [string, string, RegExp][] = [
    ["competition_full", "competition-full", /^This competition is full/],
    ["rate-limited", "rate-limited", /^You've tried too many times.*try again\.$/],
  ];

  describe.each(["true", ""])("with the teams flag %j", (flag) => {
    it.each(capacity)("%s has its own words from both callables", async (wire, reason, words) => {
      vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", flag);
      call.mockRejectedValue(refusal("resource-exhausted", wire));

      const accepted = await acceptInvite("K7M4PQX2");
      if (accepted.status !== "failure") throw new Error("expected a failure");
      expect(accepted.failure).toMatchObject({ kind: "join-refused", failure: { reason } });
      expect(acceptInviteFailureMessage(accepted.failure)).toMatch(words);
      expect(acceptInviteFailureMessage(accepted.failure)).not.toMatch(/invite/i);

      const joined = await joinCompetition("c1");
      if (joined.status !== "failure") throw new Error("expected a failure");
      expect(joined.failure.reason).toBe(reason);
      expect(competitionMembershipFailureMessage(joined.failure, "join")).toMatch(words);
    });
  });

  it("does not guess at a resource-exhausted refusal with no known reason", async () => {
    call.mockRejectedValue(refusal("resource-exhausted", "something-new"));
    expect(await joinCompetition("c1")).toMatchObject({ failure: { reason: "unknown" } });
    expect(await acceptInvite("K7M4PQX2")).toMatchObject({ failure: { kind: "invite-unavailable" } });
  });

  it("changes nothing with the flag off", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    call.mockRejectedValue(refusal("resource-exhausted", "team-full"));
    const accepted = await acceptInvite("K7M4PQX2");
    expect(accepted).toMatchObject({ status: "failure", failure: { kind: "invite-unavailable" } });
    const joined = await joinCompetition("c1");
    expect(joined).toMatchObject({ status: "failure", failure: { reason: "unknown" } });
  });
});
