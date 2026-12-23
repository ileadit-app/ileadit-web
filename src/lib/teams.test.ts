import { afterEach, describe, expect, it, vi } from "vitest";
import {
  areTeamsLocked,
  findTeamImbalance,
  initialTeamDrafts,
  isTeamsEnabled,
  nextTeamColour,
  parseTeamSizeRules,
  parseTeamSizes,
  parseTeams,
  teamCountError,
  teamInviteLabel,
  teamSizeRange,
  toTeamInputs,
  validateTeamDrafts,
  validateTeamSizes,
} from "./teams";

const draft = (key: number, name: string, colour = "#1F7A46") => ({ key, name, colour });

afterEach(() => vi.unstubAllEnvs());

describe("the teams flag", () => {
  it.each([undefined, "", "false", "1", "TRUE"])("is off for %s", (value) => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", value);
    expect(isTeamsEnabled()).toBe(false);
  });
  it("is on only for 'true'", () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "true");
    expect(isTeamsEnabled()).toBe(true);
  });
});

describe("validateTeamDrafts", () => {
  it("accepts names of 1 and 30 characters, measured after trimming", () => {
    expect(validateTeamDrafts([draft(1, "A"), draft(2, `  ${"b".repeat(30)}  `)])).toEqual({});
  });
  it("counts an emoji as one character, like the engine: 30 pass and 31 fail", () => {
    expect(validateTeamDrafts([draft(1, "🎉".repeat(30))])).toEqual({});
    expect(validateTeamDrafts([draft(1, "🎉".repeat(31))])[1]).toMatch(/30 characters or fewer/i);
  });
  it("cuts an invite label to the engine's 40 without splitting an emoji", () => {
    expect(teamInviteLabel("b".repeat(30))).toBe("b".repeat(30));
    expect(teamInviteLabel(`a${"🎉".repeat(29)}`)).toBe(`a${"🎉".repeat(19)}`);
  });
  it("refuses a blank name, 31 characters and control characters", () => {
    const errors = validateTeamDrafts([draft(1, "  "), draft(2, "b".repeat(31)), draft(3, "a\u0007b")]);
    expect(errors[1]).toMatch(/give this team a name/i);
    expect(errors[2]).toMatch(/30 characters or fewer/i);
    expect(errors[3]).toMatch(/plain text only/i);
  });
  it("flags the second of two names that differ only by case or spaces", () => {
    const errors = validateTeamDrafts([draft(1, "Sales"), draft(2, " sALES ")]);
    expect(errors[1]).toBeUndefined();
    expect(errors[2]).toMatch(/already has this name/i);
  });
  it("refuses a colour that is not #RRGGBB", () => {
    expect(validateTeamDrafts([draft(1, "A", "red")])[1]).toMatch(/choose a colour/i);
  });
});

describe("team rows", () => {
  it("limits the count to 2 to 20", () => {
    expect(teamCountError(1)).toMatch(/at least 2/);
    expect(teamCountError(2)).toBeNull();
    expect(teamCountError(20)).toBeNull();
    expect(teamCountError(21)).toMatch(/up to 20/);
  });
  it("starts with two teams of different colours and offers an unused one next", () => {
    const drafts = initialTeamDrafts();
    expect(drafts).toHaveLength(2);
    expect(drafts[0].colour).not.toBe(drafts[1].colour);
    expect(drafts.map((d) => d.colour)).not.toContain(nextTeamColour(drafts));
  });
  it("sends only the trimmed name and the colour", () => {
    expect(toTeamInputs([draft(1, " Sales ")])).toEqual([{ name: "Sales", colour: "#1F7A46" }]);
  });
});

describe("reading the competition document", () => {
  it("treats a missing, empty or malformed list as an individual competition", () => {
    for (const value of [undefined, null, [], "x", [{ name: "no id" }]]) expect(parseTeams(value)).toBeNull();
  });
  it("keeps the order and replaces an unusable colour or name", () => {
    expect(
      parseTeams([
        { id: "t2", name: "B", colour: "#abcdef" },
        { id: "t1", name: " ", colour: "url(x)" },
      ]),
    ).toEqual([
      { id: "t2", name: "B", colour: "#abcdef" },
      { id: "t1", name: "Unnamed team", colour: "#5B6B8F" },
    ]);
  });
  it("drops counts that are not whole numbers of 0 or more", () => {
    expect(parseTeamSizes({ t1: 3, t2: -1, t3: "4", t4: 1.5, t5: 0 })).toEqual({ t1: 3, t5: 0 });
    expect(parseTeamSizes(null)).toEqual({});
  });
  it("reads the size rules", () => {
    const rules = { minSize: 3, maxSize: 50, warnBelow: 6 };
    expect(parseTeamSizeRules(rules)).toEqual(rules);
    expect(parseTeamSizeRules({ minSize: 0 })).toEqual({ minSize: null, maxSize: null, warnBelow: 5 });
  });
});

describe("team sizes", () => {
  it.each([["5", "10"], ["3", "50"], ["7", "7"]])("accepts %s to %s", (min, max) => {
    expect(validateTeamSizes(min, max)).toEqual({});
  });
  it.each(["", " ", "2", "51", "5.5", "-5", "abc", "1e1", "0x10", "5.0", "+5", " 5"])("refuses %j in either field", (value) => {
    expect(validateTeamSizes(value, "50")).toEqual({ min: "Enter a whole number from 3 to 50." });
    expect(validateTeamSizes("3", value)).toEqual({ max: "Enter a whole number from 3 to 50." });
  });
  it("refuses a smallest team above the biggest", () => {
    expect(validateTeamSizes("11", "10")).toEqual({
      max: "The biggest team can't be smaller than the smallest team.",
    });
  });
  it("words the range", () => {
    expect(teamSizeRange(5, 10)).toBe("5 to 10");
    expect(teamSizeRange(6, 6)).toBe("6");
  });
});

describe("areTeamsLocked", () => {
  const active = { status: "active" as const, startDate: "2027-01-04", timeZone: "Europe/London" };

  it("is open before the start and while the status is not known", () => {
    expect(areTeamsLocked({ ...active, status: "scheduled" })).toBe(false);
    expect(areTeamsLocked({ ...active, status: null })).toBe(false);
  });
  it("stays open to the end of day 1 in the competition's zone, then locks", () => {
    expect(areTeamsLocked(active, new Date("2027-01-04T23:59:00Z"))).toBe(false);
    expect(areTeamsLocked(active, new Date("2027-01-05T00:01:00Z"))).toBe(true);
    expect(
      areTeamsLocked({ ...active, timeZone: "America/New_York" }, new Date("2027-01-05T00:01:00Z")),
    ).toBe(false);
  });
  it("is locked once the competition is over, even on the start date", () => {
    const now = new Date("2027-01-04T12:00:00Z");
    expect(areTeamsLocked({ ...active, status: "finalising" }, now)).toBe(true);
    expect(areTeamsLocked({ ...active, status: "finished" }, now)).toBe(true);
  });
});

describe("findTeamImbalance", () => {
  const teams = [
    { id: "t1", name: "Sales", colour: "#1F7A46" },
    { id: "t2", name: "Ops", colour: "#F8A92F" },
  ];
  it("allows a difference of 2 and reports 3", () => {
    expect(findTeamImbalance(teams, { t1: 5, t2: 3 })).toBeNull();
    expect(findTeamImbalance(teams, { t1: 6, t2: 3 })).toEqual({
      biggest: { name: "Sales", size: 6 },
      smallest: { name: "Ops", size: 3 },
    });
  });
  it("says nothing when a size is unknown", () => {
    expect(findTeamImbalance(teams, { t1: 9 })).toBeNull();
  });
});
