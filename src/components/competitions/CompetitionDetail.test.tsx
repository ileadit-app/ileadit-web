import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { CompetitionDetail } from "./CompetitionDetail";
import { leaveCompetition } from "@/lib/leaveCompetition";

/**
 * Pins WEB-3 item 6's "Back to dashboard" link on the happy path. Before
 * this ticket, that link only existed in `StatusPage` (the
 * not-found/denied/error branches) — a signed-in, successfully-loaded
 * render had no way back to `/dashboard` except the browser's own back
 * button.
 *
 * Deliberately picks a "not-member, scheduled" competition state, which is
 * the cheapest state to mock: `TodayCard` and `CompetitionLeaderboard` are
 * both gated on membership and never mount, so this file only needs to
 * mock the three hooks `CompetitionDetail.tsx` itself calls
 * unconditionally (`useCompetitionDetail`, `useOwnMembership`,
 * `useCompetitionPlayers`) plus `useUser` — same mocking boundary already
 * used by `InviteLanding.test.tsx` for the first two.
 */

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const useUserMock = vi.fn();
vi.mock("@/context/AuthContext", () => ({
  useUser: () => useUserMock(),
}));

const useCompetitionDetailMock = vi.fn();
const useOwnMembershipMock = vi.fn();
const useCompetitionPlayersMock = vi.fn();
vi.mock("@/lib/competitionDetail", () => ({
  useCompetitionDetail: (id: string) => useCompetitionDetailMock(id),
  useOwnMembership: (uid: string | null, id: string) => useOwnMembershipMock(uid, id),
  useCompetitionPlayers: (id: string, enabled: boolean) => useCompetitionPlayersMock(id, enabled),
}));

vi.mock("@/lib/joinCompetition", () => ({ joinCompetition: vi.fn() }));
vi.mock("@/lib/leaveCompetition", () => ({ leaveCompetition: vi.fn() }));
// TodayCard reads real Firestore hooks (`useAccountGameState`,
// `useWarmupDaysConfig`) via a real `getFirebaseDb()` — irrelevant to this
// file's WEB-4 item 3 leave-flow tests, which only need an ACTIVE member to
// render *something* in that slot. Stub it out rather than also mocking two
// more hooks this file has no other reason to touch.
vi.mock("./TodayCard", () => ({ TodayCard: () => null }));
// INVITE-2: the organiser gate and the panel are stubbed so the tests can pin
// WHERE the panel renders without pulling in the invite callables.
const organiserMock = vi.fn(() => "not-organiser");
vi.mock("@/lib/useIsCompetitionOrganiser", () => ({
  useIsCompetitionOrganiser: () => organiserMock(),
}));
vi.mock("./InvitePanel", () => ({
  InvitePanel: () => <div data-testid="invite-panel" />,
}));
vi.mock("./TeamInvitesPanel", () => ({
  TeamInvitesPanel: () => <div data-testid="team-panel" />,
}));

const COMPETITION_ID = "comp-123";

beforeEach(() => {
  useUserMock.mockReset();
  useCompetitionDetailMock.mockReset();
  useOwnMembershipMock.mockReset();
  useCompetitionPlayersMock.mockReset();
  organiserMock.mockReset();
  organiserMock.mockReturnValue("not-organiser");

  useUserMock.mockReturnValue({ user: { uid: "u1" } });
  useCompetitionDetailMock.mockReturnValue({
    status: "success",
    competition: {
      id: COMPETITION_ID,
      name: "March Madness Steps",
      description: null,
      imageUrl: null,
      backgroundImageUrl: null,
      status: "scheduled",
      startDate: "2026-10-01",
      endDate: "2026-10-08",
      durationDays: 7,
      playerCount: 12,
      winnerIds: [],
    },
  });
  useOwnMembershipMock.mockReturnValue({ status: "not-member" });
  useCompetitionPlayersMock.mockReturnValue({ status: "loading" });
});

describe("CompetitionDetail — sponsor line (WEB-SPONSOR-NAME r2)", () => {
  function withSponsor(sponsorName: string | null | undefined) {
    // Aliased: the hook-named mock would trip rules-of-hooks inside a plain helper.
    const detailMock = useCompetitionDetailMock;
    const current = detailMock();
    detailMock.mockReturnValue({
      status: "success",
      competition: { ...current.competition, sponsorName },
    });
  }

  it("shows 'Sponsored by {sponsorName}' on the hero when the competition has one", () => {
    withSponsor("Acme Ltd");
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getByText("Sponsored by Acme Ltd")).toBeInTheDocument();
  });

  it("shows no sponsor line when sponsorName is null, absent or blank", () => {
    for (const value of [null, undefined, "   "]) {
      withSponsor(value);
      const { unmount } = render(<CompetitionDetail competitionId={COMPETITION_ID} />);
      expect(screen.queryByText(/sponsored by/i)).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe("CompetitionDetail — Local to line (LOCAL-2)", () => {
  function withLocalTo(localTo: unknown) {
    const detailMock = useCompetitionDetailMock;
    const current = detailMock();
    detailMock.mockReturnValue({
      status: "success",
      competition: { ...current.competition, localTo },
    });
  }

  it("shows 'Local to {cityName} · {radiusKm} km' when localTo is set", () => {
    withLocalTo({ cityId: 2644688, cityName: "Leeds", countryIso2: "GB", radiusKm: 25 });
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getByText("Local to Leeds · 25 km")).toBeInTheDocument();
  });

  it("shows no Local to line when localTo is null or absent", () => {
    for (const value of [null, undefined]) {
      withLocalTo(value);
      const { unmount } = render(<CompetitionDetail competitionId={COMPETITION_ID} />);
      expect(screen.queryByText(/local to/i)).not.toBeInTheDocument();
      unmount();
    }
  });
});

describe("CompetitionDetail — WEB-3 item 6 back-to-dashboard link", () => {
  it("MUT-BACKLINK: the happy path renders a link back to /dashboard", () => {
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    const backLink = screen.getByRole("link", { name: /back to dashboard/i });
    expect(backLink).toHaveAttribute("href", "/dashboard");
  });
});

/**
 * WEB-3 item 3 / engine ticket JOIN-1: `MembershipCta`'s non-member branch
 * for `status === "active"` now offers a real Join button on the exact day
 * the competition started (`canStillJoin`, CompetitionDetail.tsx), instead
 * of always showing the refusal message. Uses fake timers to pin "now" to a
 * specific instant/zone the same way `InviteLanding.test.tsx`'s
 * MUT-JOIN1-DAYONE/MUT-JOIN1-PASTDAY pair does, since neither
 * `isDayOneOfActiveCompetition` nor this component accept a test-only `now`
 * override.
 */
describe("CompetitionDetail — WEB-3 item 3 / JOIN-1 day-one join", () => {
  it("MUT-JOIN1-DETAIL-DAYONE: active competition, startDate is today (competition zone) — shows Join, not the refusal", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T10:00:00Z"));
    try {
      useCompetitionDetailMock.mockReturnValue({
        status: "success",
        competition: {
          id: COMPETITION_ID,
          name: "March Madness Steps",
          description: null,
          imageUrl: null,
          backgroundImageUrl: null,
          status: "active",
          startDate: "2026-09-21",
          endDate: "2026-09-28",
          durationDays: 7,
          playerCount: 12,
          winnerIds: [],
          timeZone: "Europe/London",
        },
      });

      render(<CompetitionDetail competitionId={COMPETITION_ID} />);

      expect(screen.getByRole("button", { name: /join competition/i })).toBeInTheDocument();
      expect(screen.queryByText(/new joins closed after its first day/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("MUT-JOIN1-DETAIL-PASTDAY: active competition, startDate was an earlier day — still the refusal, no Join button", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T10:00:00Z"));
    try {
      useCompetitionDetailMock.mockReturnValue({
        status: "success",
        competition: {
          id: COMPETITION_ID,
          name: "March Madness Steps",
          description: null,
          imageUrl: null,
          backgroundImageUrl: null,
          status: "active",
          startDate: "2026-09-14",
          endDate: "2026-09-21",
          durationDays: 7,
          playerCount: 12,
          winnerIds: [],
          timeZone: "Europe/London",
        },
      });

      render(<CompetitionDetail competitionId={COMPETITION_ID} />);

      expect(screen.queryByRole("button", { name: /join competition/i })).not.toBeInTheDocument();
      expect(screen.getByText(/new joins closed after its first day/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * WEB-4 item 3 / engine ticket LEAVE-1 (in progress): an ACTIVE member now
 * sees a "Leave competition" option (previously only a `scheduled` member
 * did), and leaving an active one goes through the styled, destructive
 * `ConfirmDialog` — never the plain browser `window.confirm` a scheduled
 * leave still uses. A `finalising` member must still see no Leave option at
 * all.
 */
function mockActiveMember() {
  useCompetitionDetailMock.mockReturnValue({
    status: "success",
    competition: {
      id: COMPETITION_ID,
      name: "March Madness Steps",
      description: null,
      imageUrl: null,
      backgroundImageUrl: null,
      status: "active",
      startDate: "2026-09-01",
      endDate: "2026-09-28",
      durationDays: 28,
      playerCount: 12,
      winnerIds: [],
      timeZone: "Europe/London",
    },
  });
  useOwnMembershipMock.mockReturnValue({
    status: "member",
    player: {
      displayName: "Test Player",
      avatarIndex: 0,
      points: 120,
      todayPoints: 5,
      livesRemaining: 3,
      eliminated: false,
      frozenRank: null,
    },
  });
}

describe("CompetitionDetail — WEB-4 item 3 / LEAVE-1 active-leave UI", () => {
  beforeEach(() => {
    vi.mocked(leaveCompetition).mockReset();
  });

  it("MUT-LEAVE1-ACTIVE-OPTION: an active member sees a Leave competition option", () => {
    mockActiveMember();
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    expect(screen.getByRole("button", { name: /leave competition/i })).toBeInTheDocument();
  });

  it("MUT-LEAVE1-FINALISING-NO-OPTION: a finalising member sees no Leave option", () => {
    mockActiveMember();
    useCompetitionDetailMock.mockReturnValue({
      status: "success",
      competition: {
        id: COMPETITION_ID,
        name: "March Madness Steps",
        description: null,
        imageUrl: null,
        backgroundImageUrl: null,
        status: "finalising",
        startDate: "2026-09-01",
        endDate: "2026-09-28",
        durationDays: 28,
        playerCount: 12,
        winnerIds: [],
        timeZone: "Europe/London",
      },
    });

    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    expect(screen.queryByRole("button", { name: /leave competition/i })).not.toBeInTheDocument();
  });

  it("MUT-LEAVE1-STYLED-DIALOG: clicking Leave on an active competition opens the styled ConfirmDialog, not window.confirm", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    mockActiveMember();
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    fireEvent.click(screen.getByRole("button", { name: /leave competition/i }));

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: /leave march madness steps\?/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/you'll lose your points in this competition and you can't re-join it/i),
    ).toBeInTheDocument();
    confirmSpy.mockRestore();
  });

  it("MUT-LEAVE1-DESTRUCTIVE-CLASS: the dialog's confirm button uses the destructive coral styling", () => {
    mockActiveMember();
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    fireEvent.click(screen.getByRole("button", { name: /leave competition/i }));

    // Two "Leave competition" controls now exist: the text-link that opened
    // the dialog, and the dialog's own confirm button — the confirm button
    // is the last one rendered.
    const buttons = screen.getAllByRole("button", { name: /leave competition/i });
    const confirmButton = buttons[buttons.length - 1];
    expect(confirmButton.className).toContain("bg-destructive");
    expect(confirmButton.className).toContain("text-destructive-foreground");
  });

  it("MUT-LEAVE1-CONFIRM-CALLS-LEAVE: confirming calls leaveCompetition and reflects success", async () => {
    vi.mocked(leaveCompetition).mockResolvedValue({
      status: "success",
      result: { left: true, notMember: false, playerCount: 11 },
    });
    mockActiveMember();
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    fireEvent.click(screen.getByRole("button", { name: /leave competition/i }));
    const buttons = screen.getAllByRole("button", { name: /leave competition/i });
    fireEvent.click(buttons[buttons.length - 1]);

    expect(leaveCompetition).toHaveBeenCalledWith(COMPETITION_ID);
    // The mocked competition's `startDate` (2026-09-01) is not "today," so
    // once `isMember` flips to false the non-member/active branch correctly
    // shows the refusal message rather than a Join button (JOIN-1's
    // day-one-only re-join window) — asserting the dialog itself has closed
    // is the part this test actually needs to pin.
    await screen.findByText(/new joins closed after its first day/i);
    expect(screen.queryByRole("heading", { name: /leave march madness steps\?/i })).not.toBeInTheDocument();
  });

  it("MUT-LEAVE1-CANCEL-NO-CALL: cancelling the dialog does not call leaveCompetition", () => {
    mockActiveMember();
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);

    fireEvent.click(screen.getByRole("button", { name: /leave competition/i }));
    fireEvent.click(screen.getByRole("button", { name: /^cancel$/i }));

    expect(leaveCompetition).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /leave march madness steps\?/i })).not.toBeInTheDocument();
  });

  it("MUT-LEAVE1-SCHEDULED-STILL-WINDOWCONFIRM: leaving a SCHEDULED competition still uses window.confirm, not the styled dialog", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    useCompetitionDetailMock.mockReturnValue({
      status: "success",
      competition: {
        id: COMPETITION_ID,
        name: "March Madness Steps",
        description: null,
        imageUrl: null,
        backgroundImageUrl: null,
        status: "scheduled",
        startDate: "2026-10-01",
        endDate: "2026-10-08",
        durationDays: 7,
        playerCount: 12,
        winnerIds: [],
      },
    });
    useOwnMembershipMock.mockReturnValue({
      status: "member",
      player: {
        displayName: "Test Player",
        avatarIndex: 0,
        points: 0,
        todayPoints: 0,
        livesRemaining: 3,
        eliminated: false,
        frozenRank: null,
      },
    });

    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    fireEvent.click(screen.getByRole("button", { name: /leave competition/i }));

    expect(confirmSpy).toHaveBeenCalledWith(
      "Leave this competition? You can rejoin any time before it starts.",
    );
    expect(screen.queryByRole("heading", { name: /leave march madness steps\?/i })).not.toBeInTheDocument();
    confirmSpy.mockRestore();
  });
});

describe("CompetitionDetail: team links (WEB-TEAMS-PORTAL-1)", () => {
  function renderTeams(change: object = {}) {
    const detailMock = useCompetitionDetailMock;
    const current = detailMock();
    detailMock.mockReturnValue({
      status: "success",
      competition: {
        ...current.competition,
        teams: [{ id: "t1", name: "Sales", colour: "#1F7A46" }],
        teamSizes: {},
        teamRules: { minSize: 3, maxSize: 50 },
        ...change,
      },
    });
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
  }
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "true");
    organiserMock.mockReturnValue("organiser");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("puts the team panel first, instead of the plain one, while teams are open", () => {
    renderTeams();
    expect(screen.getByTestId("invite-first")).toContainElement(screen.getByTestId("team-panel"));
    expect(screen.queryByTestId("invite-panel")).toBeNull();
    expect(screen.queryByText(/nobody can join/i)).toBeNull();
  });
  it("moves it to the bottom once the teams are locked", () => {
    renderTeams({ status: "finished", inviteOnly: true });
    expect(screen.getByTestId("team-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("invite-first")).toBeNull();
  });
  it("keeps the plain panel when the flag is off or the competition has no teams", () => {
    renderTeams({ teams: null });
    expect(screen.getByTestId("invite-panel")).toBeInTheDocument();
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_TEAMS_ENABLED", "");
    renderTeams();
    expect(screen.getByTestId("invite-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("team-panel")).toBeNull();
  });
  it("shows nothing to someone who is not the organiser", () => {
    organiserMock.mockReturnValue("not-organiser");
    renderTeams();
    expect(screen.queryByTestId("team-panel")).toBeNull();
  });
});

describe("CompetitionDetail — Invite only (INVITE-2)", () => {
  function withInviteOnly(inviteOnly: unknown) {
    const detailMock = useCompetitionDetailMock;
    const current = detailMock();
    detailMock.mockReturnValue({
      status: "success",
      competition: { ...current.competition, inviteOnly },
    });
  }

  it("shows the Invite only badge when inviteOnly is true", () => {
    withInviteOnly(true);
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getByTestId("invite-only-badge")).toBeInTheDocument();
  });

  it("shows no badge for false or absent", () => {
    for (const value of [false, undefined]) {
      withInviteOnly(value);
      const { unmount } = render(<CompetitionDetail competitionId={COMPETITION_ID} />);
      expect(screen.queryByTestId("invite-only-badge")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("puts the invite panel first, once, for the organiser of an invite-only competition", () => {
    withInviteOnly(true);
    organiserMock.mockReturnValue("organiser");
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getAllByTestId("invite-panel")).toHaveLength(1);
    expect(screen.getByTestId("invite-first")).toContainElement(screen.getByTestId("invite-panel"));
    expect(screen.getByText(/next step: create an invite link/i)).toBeInTheDocument();
  });

  it("keeps the panel at the bottom, with no 'next step' line, for a public competition's organiser", () => {
    withInviteOnly(false);
    organiserMock.mockReturnValue("organiser");
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getAllByTestId("invite-panel")).toHaveLength(1);
    expect(screen.queryByTestId("invite-first")).not.toBeInTheDocument();
  });

  it("shows no invite panel to a non-organiser, even on an invite-only competition", () => {
    withInviteOnly(true);
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.queryByTestId("invite-panel")).not.toBeInTheDocument();
  });

  const INVITE_ONLY_LINE = "This competition is invite only. Ask the organiser for an invite code.";

  it("MUT-NOJOIN-1: a non-member, non-organiser sees no Join button on an invite-only competition, just the line", () => {
    withInviteOnly(true);
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.queryByRole("button", { name: /join competition/i })).not.toBeInTheDocument();
    expect(screen.getByText(INVITE_ONLY_LINE)).toBeInTheDocument();
  });

  it("MUT-NOJOIN-2: the same holds on an active competition's first day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T10:00:00Z"));
    try {
      const detailMock = useCompetitionDetailMock;
      const current = detailMock();
      detailMock.mockReturnValue({
        status: "success",
        competition: {
          ...current.competition,
          status: "active",
          startDate: "2026-09-21",
          endDate: "2026-09-28",
          timeZone: "Europe/London",
          inviteOnly: true,
        },
      });
      render(<CompetitionDetail competitionId={COMPETITION_ID} />);
      expect(screen.queryByRole("button", { name: /join competition/i })).not.toBeInTheDocument();
      expect(screen.getByText(INVITE_ONLY_LINE)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("MUT-NOJOIN-3: the organiser of an invite-only competition sees no change (Join stays, no line)", () => {
    withInviteOnly(true);
    organiserMock.mockReturnValue("organiser");
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getByRole("button", { name: /join competition/i })).toBeInTheDocument();
    expect(screen.queryByText(INVITE_ONLY_LINE)).not.toBeInTheDocument();
  });

  it("MUT-NOJOIN-4: a member of an invite-only competition sees no change (You're in, no line)", () => {
    withInviteOnly(true);
    useOwnMembershipMock.mockReturnValue({ status: "member", player: { points: 0 } });
    render(<CompetitionDetail competitionId={COMPETITION_ID} />);
    expect(screen.getByText("You're in")).toBeInTheDocument();
    expect(screen.queryByText(INVITE_ONLY_LINE)).not.toBeInTheDocument();
  });

  it("MUT-NOJOIN-5: a non-invite-only competition still offers Join, with no line", () => {
    for (const value of [false, undefined]) {
      withInviteOnly(value);
      const { unmount } = render(<CompetitionDetail competitionId={COMPETITION_ID} />);
      expect(screen.getByRole("button", { name: /join competition/i })).toBeInTheDocument();
      expect(screen.queryByText(INVITE_ONLY_LINE)).not.toBeInTheDocument();
      unmount();
    }
  });
});
