import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { InviteCodeLanding } from "@/components/invite/InviteCodeLanding";
import { ShopInviteLanding } from "@/components/invite/ShopInviteLanding";
import { InviteLanding } from "@/components/invite/InviteLanding";
import { CompetitionDetail } from "@/components/competitions/CompetitionDetail";

/**
 * WEB-TEAMS-JOIN-1: joining a team competition from each place the website can
 * join. Only the callable boundary and the Firestore hooks are stand-ins; the
 * invite and join wrappers, the refusal mapping and the picker are real.
 */

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,stub") },
}));

const { call, user, detail } = vi.hoisted(() => ({
  call: vi.fn(),
  user: { value: {} as object },
  detail: { value: {} as object },
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_: unknown, name: string) => (data: unknown) => call(name, data),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));
vi.mock("@/context/AuthContext", () => ({ useUser: () => user.value }));
vi.mock("@/lib/competitionDetail", () => ({
  useCompetitionDetail: () => ({ status: "success", competition: detail.value }),
  useOwnMembership: () => ({ status: "not-member" }),
  useCompetitionPlayers: () => ({ status: "idle" }),
}));
vi.mock("@/lib/useIsCompetitionOrganiser", () => ({
  useIsCompetitionOrganiser: () => "not-organiser",
}));

const SALES = { id: "t1", name: "Sales", colour: "#1F7A46", members: 9, full: false };
const OPS = { id: "t2", name: "Operations", colour: "#F8A92F", members: 6, full: false };
const FULL = { id: "t3", name: "Finance", colour: "#D14451", members: 10, full: true };

let preview: object;
let refuse: { code: string; reason: string } | null;
/** Set when the player is already in: the engine answers with their own team. */
let actualTeam: string | null;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "true");
  user.value = { status: "signed-in", user: { uid: "u1" } };
  detail.value = {
    id: "c1", name: "Spring Sprint", description: null, imageUrl: null, backgroundImageUrl: null,
    status: "scheduled", startDate: "2099-06-01", endDate: "2099-06-14", durationDays: 14,
    timeZone: "Europe/London", playerCount: 25, winnerIds: [],
    teams: [SALES, OPS, FULL].map(({ id, name, colour }) => ({ id, name, colour })),
    teamSizes: { t1: 9, t2: 6, t3: 10 },
    teamRules: { minSize: 3, maxSize: 10 },
  };
  preview = { teams: [SALES, OPS, FULL] };
  refuse = null;
  actualTeam = null;
  call.mockReset();
  call.mockImplementation(async (name: string, data: { teamId?: string }) => {
    if (name === "previewInvite") {
      return {
        data: {
          available: true, competitionId: "c1", competitionName: "Spring Sprint", description: null,
          startDate: "2099-06-01", endDate: "2099-06-14", durationDays: 14, status: "scheduled",
          dayNumber: null, playerCount: 25, ...preview,
        },
      };
    }
    if (refuse) {
      throw Object.assign(new Error("engine words"), {
        code: `functions/${refuse.code}`,
        details: { reason: refuse.reason },
      });
    }
    return {
      data: {
        competitionId: "c1", dayNumber: null, joined: !actualTeam, alreadyMember: !!actualTeam,
        // A late joiner has no team, so the engine names none.
        ...("teamJoinsClosed" in preview && preview.teamJoinsClosed === true
          ? {}
          : { teamId: actualTeam ?? data.teamId ?? "t1" }),
      },
    };
  });
});
afterEach(() => vi.unstubAllEnvs());

const joins = () => call.mock.calls.filter(([name]) => name !== "previewInvite");
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const renderCode = () => render(<InviteCodeLanding code="K7M4PQX2" />);

async function pick(name: RegExp) {
  fireEvent.click(await screen.findByRole("radio", { name }));
  fireEvent.click(button(/^Continue with/));
  fireEvent.click(button(/^Yes, join/));
}

describe("an invite that names no team", () => {
  it("needs a choice and a confirmation, then sends that team", async () => {
    renderCode();
    expect(await screen.findByRole("button", { name: "Choose a team" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Operations 6 joined/ }));
    fireEvent.click(button("Continue with Operations"));
    const heading = screen.getByRole("heading", { name: "You're joining Operations" });
    expect(heading).toHaveFocus();
    expect(joins()).toEqual([]);

    fireEvent.click(button("Yes, join Operations"));
    expect(await screen.findByText("You're on Operations.")).toBeInTheDocument();
    expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2", teamId: "t2" }]]);
  });

  it("can go back and change the choice", async () => {
    renderCode();
    fireEvent.click(await screen.findByRole("radio", { name: /Sales/ }));
    fireEvent.click(button("Continue with Sales"));
    fireEvent.click(button("Choose a different team"));
    expect(screen.getByRole("radio", { name: /Sales/ })).toBeChecked();
    expect(joins()).toEqual([]);
  });

  it("does not let a full team be chosen", async () => {
    renderCode();
    expect(await screen.findByRole("radio", { name: /Finance Full, 10 joined/ })).toBeDisabled();
  });

  it("says so when every team is full", async () => {
    preview = { teams: [FULL] };
    renderCode();
    expect(await screen.findByText(/^Every team is full/)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("returns to the list, with that team disabled, when it filled up meanwhile", async () => {
    refuse = { code: "resource-exhausted", reason: "team-full" };
    renderCode();
    await pick(/Sales/);
    expect(await screen.findByText("That team is full. Choose another team.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Sales/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Operations/ })).toBeEnabled();
  });

  it("takes the controls away once teams are locked", async () => {
    refuse = { code: "failed-precondition", reason: "team-joins-closed" };
    renderCode();
    await pick(/Sales/);
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Teams are locked, so nobody else can join\./);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: /join/i })).toBeNull();
  });
});

describe("a double click", () => {
  it.each([
    ["Join Sales", { teams: [SALES, OPS], teamId: "t1" }, async () => {}],
    ["Yes, join Sales", { teams: [SALES, OPS] }, async () => {
      fireEvent.click(await screen.findByRole("radio", { name: /Sales/ }));
      fireEvent.click(button("Continue with Sales"));
    }],
  ])("on %s makes one call", async (name, shown, before) => {
    preview = shown;
    renderCode();
    await before();
    const join = await screen.findByRole("button", { name });
    fireEvent.click(join);
    fireEvent.click(join);
    expect(await screen.findByText("You're on Sales.")).toBeInTheDocument();
    expect(joins()).toHaveLength(1);
  });
});

describe("a full competition and the rate limit", () => {
  it.each([
    ["competition_full", /^This competition is full/],
    ["rate-limited", /^You've tried too many times/],
  ])("%s keeps the teams and does not blame the invite or the team", async (reason, words) => {
    refuse = { code: "resource-exhausted", reason };
    renderCode();
    await pick(/Sales/);
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(screen.queryByText(/invite isn't available|team is full/)).toBeNull();
    expect(button("Yes, join Sales")).toBeEnabled();
  });
});

describe("a shop code whose invite has a team", () => {
  it("names the team and joins with the round's own invite code", async () => {
    preview = {
      teams: [SALES, OPS], teamId: "t1", inviteCode: "K7M4PQX2",
      shop: {
        code: "BEAN26", shopName: "Bean Shop", roundNumber: 1, roundCount: 4,
        startDay: "2099-06-01", endDay: "2099-06-14", status: "scheduled",
      },
    };
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByRole("heading", { name: "You're joining Sales" })).toBeInTheDocument();
    expect(screen.getByText(/Bean Shop/)).toBeInTheDocument();
    fireEvent.click(button("Join Sales"));
    expect(await screen.findByText("You're on Sales.")).toBeInTheDocument();
    expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2" }]]);
  });
});

describe("an invite for one team", () => {
  beforeEach(() => {
    preview = { teams: [SALES, OPS, FULL], teamId: "t1" };
  });

  it("names the team, offers no choice and lets the invite carry the team", async () => {
    renderCode();
    expect(await screen.findByRole("heading", { name: "You're joining Sales" })).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(button("Join Sales"));
    expect(await screen.findByText("You're on Sales.")).toBeInTheDocument();
    expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2" }]]);
  });

  it("tells someone already in which team they are really on", async () => {
    actualTeam = "t2";
    renderCode();
    fireEvent.click(await screen.findByRole("button", { name: "Join Sales" }));
    expect(await screen.findByText("You're on Operations.")).toBeInTheDocument();
    expect(screen.queryByText("You're on Sales.")).toBeNull();
  });

  it("names no team rather than the wrong one when theirs is not listed", async () => {
    actualTeam = "gone";
    renderCode();
    fireEvent.click(await screen.findByRole("button", { name: "Join Sales" }));
    expect(await screen.findByText(/good luck out there/)).toBeInTheDocument();
    expect(screen.queryByText(/You're on/)).toBeNull();
  });

  it("offers no join when that team is full", async () => {
    preview = { teams: [SALES, FULL], teamId: "t3" };
    renderCode();
    expect(await screen.findByText(/^This team is full\. Ask whoever sent the link/)).toHaveAttribute("role", "status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
  });

  it("suggests a reload when its own team is missing from the list", async () => {
    preview = { teams: [OPS], teamId: "t1" };
    renderCode();
    expect(await screen.findByText("Reload to see your team.")).toBeInTheDocument();
    expect(button("Join this team")).toBeEnabled();
  });

  it("announces it as an alert when the join itself was refused", async () => {
    refuse = { code: "resource-exhausted", reason: "team-full" };
    renderCode();
    fireEvent.click(await screen.findByRole("button", { name: "Join Sales" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/^This team is full\./);
  });

  it("shows the team to a signed-out visitor, without a join button", async () => {
    user.value = { status: "signed-out", user: null };
    renderCode();
    expect(await screen.findByTestId("invite-team-note")).toHaveTextContent("You're joining Sales");
    expect(screen.queryByText(/join on any day/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
  });
});

describe("an invite after teams have locked", () => {
  const NOTE = "Teams are locked now, so you'll play for yourself in this competition.";
  const late = { status: "active", dayNumber: 3 };

  // The engine lists the teams, and may name the invite's own one.
  it.each([
    ["teams", { teams: [SALES, OPS] }],
    ["the invite's own team", { teams: [SALES, OPS], teamId: "t1" }],
  ])("with %s in the preview: says so and joins with no team", async (_, extra) => {
    preview = { ...late, ...extra, teamJoinsClosed: true };
    renderCode();
    expect(await screen.findByText(NOTE)).toHaveAttribute("role", "status");
    expect(screen.getByText(/earlier days count as 0/)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/You're joining Sales|Pick your team/)).toBeNull();
    fireEvent.click(button("Join competition"));
    expect(await screen.findByText(/good luck out there/)).toBeInTheDocument();
    expect(screen.queryByText(/You're on/)).toBeNull();
    expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2" }]]);
  });

  it("says nothing about teams in an individual competition", async () => {
    preview = { ...late, teamJoinsClosed: true };
    renderCode();
    expect(await screen.findByRole("button", { name: "Join competition" })).toBeEnabled();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it.each([[false], [undefined]])("teamJoinsClosed %s keeps the picker", async (teamJoinsClosed) => {
    preview = { teams: [SALES, OPS], teamJoinsClosed };
    renderCode();
    expect(await screen.findByRole("heading", { name: "Pick your team" })).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("shows no note with the flag off", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    preview = { ...late, teams: [SALES], teamJoinsClosed: true };
    renderCode();
    fireEvent.click(await screen.findByRole("button", { name: "Join competition" }));
    await waitFor(() => expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2" }]]));
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  describe.each([
    ["iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"],
    ["Android", "Mozilla/5.0 (Linux; Android 14; Pixel 8)"],
    ["desktop", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"],
  ])("signed out on %s", (_, userAgent) => {
    beforeEach(() => {
      user.value = { status: "signed-out", user: null };
      preview = { ...late, teams: [SALES], teamId: "t1", teamJoinsClosed: true };
      vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
    });
    afterEach(() => vi.restoreAllMocks());

    it("shows the same note beside the store badges", async () => {
      renderCode();
      expect(await screen.findByTestId("invite-team-note")).toHaveTextContent(NOTE);
      expect(screen.queryByText(/You're joining|Join before the end of day 1/)).toBeNull();
      expect(screen.getByText(/You can join on any day/)).toBeInTheDocument();
    });

    it("shows no note with the flag off", async () => {
      vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
      renderCode();
      expect(await screen.findByText(/You can join on any day/)).toBeInTheDocument();
      expect(screen.queryByTestId("invite-team-note")).toBeNull();
    });
  });
});

describe("the desktop invite page, signed out", () => {
  /** The column that holds the note, after the shop card. */
  const column = () => screen.getByText("You're invited to play").parentElement!;

  it("has no empty box when there is no team note", async () => {
    user.value = { status: "signed-out", user: null };
    preview = {};
    renderCode();
    await screen.findByText("You're invited to play");
    expect(screen.queryByTestId("invite-team-note")).toBeNull();
    expect([...column().children].filter((child) => child.childNodes.length === 0)).toEqual([]);
  });

  it("keeps the note when there is one", async () => {
    user.value = { status: "signed-out", user: null };
    renderCode();
    const note = await screen.findByTestId("invite-team-note");
    expect(column()).toContainElement(note);
  });
});

describe.each([
  ["the competition page", () => <CompetitionDetail competitionId="c1" />],
  ["a competition-ID link", () => <InviteLanding competitionId="c1" />],
])("joining from %s", (_, view) => {
  it("uses the same picker and sends the team", async () => {
    render(view());
    expect(screen.getByRole("radio", { name: /Finance Full/ })).toBeDisabled();
    await pick(/Operations/);
    await waitFor(() =>
      expect(joins()).toEqual([["joinCompetition", { competitionId: "c1", teamId: "t2" }]]),
    );
  });

  it("is the plain Join button with the flag off", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    render(view());
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(button("Join competition"));
    await waitFor(() => expect(joins()).toEqual([["joinCompetition", { competitionId: "c1" }]]));
  });
});

describe("a team that fills up while the competition page is open", () => {
  const fillOperations = () => {
    detail.value = { ...detail.value, teamSizes: { t1: 9, t2: 10, t3: 10 } };
  };

  it("says why it went back to the list from the confirm step", () => {
    const { rerender } = render(<CompetitionDetail competitionId="c1" />);
    fireEvent.click(screen.getByRole("radio", { name: /Operations/ }));
    fireEvent.click(button("Continue with Operations"));
    fillOperations();
    rerender(<CompetitionDetail competitionId="c1" />);
    expect(screen.getByRole("alert")).toHaveTextContent("That team is full. Choose another team.");
    expect(screen.getByRole("radio", { name: /Operations Full/ })).toBeDisabled();
    expect(button("Choose a team")).toBeDisabled();
  });

  it("does not say so while this player's own join is what filled it", async () => {
    let answer: (value: object) => void = () => {};
    call.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { rerender } = render(<CompetitionDetail competitionId="c1" />);
    await pick(/Operations/);
    fillOperations();
    rerender(<CompetitionDetail competitionId="c1" />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button("Joining…")).toBeDisabled();
    await act(async () => answer({ data: { teamId: "t2" } }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

describe("invite codes with the flag off", () => {
  it("ignore the team data", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    preview = { teams: [SALES], teamId: "t1" };
    renderCode();
    fireEvent.click(await screen.findByRole("button", { name: "Join competition" }));
    await waitFor(() => expect(joins()).toEqual([["acceptInvite", { code: "K7M4PQX2" }]]));
    expect(screen.queryByText(/Sales/)).toBeNull();
  });
});
