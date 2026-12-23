import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TeamInvitesPanel } from "./TeamInvitesPanel";

/** Mocked at the callable boundary, so the wrappers and messages are real. */

type Handler = (data: Record<string, unknown>) => unknown;
const engine: Record<string, ReturnType<typeof vi.fn<Handler>>> = {
  listInvites: vi.fn<Handler>(),
  createInvite: vi.fn<Handler>(),
  previewInvite: vi.fn<Handler>(),
  revokeInvite: vi.fn<Handler>(),
};
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => async (data: Record<string, unknown>) => ({
    data: await engine[name](data),
  }),
}));
vi.mock("@/lib/functions", () => ({ getFunctionsClient: () => ({}) }));
vi.mock("@/lib/qrCode", () => ({
  useQrDataUrl: (url: string) => ({ status: "success", dataUrl: `data:image/png;base64,${btoa(url)}` }),
}));

const writeText = vi.fn();
Object.assign(navigator, { clipboard: { writeText } });

const competition = {
  id: "comp_1",
  status: "scheduled" as const,
  startDate: "2099-01-04",
  timeZone: "Europe/London",
  teams: [
    { id: "t1", name: "Sales", colour: "#1F7A46" },
    { id: "t2", name: "Ops", colour: "#F8A92F" },
  ],
  teamSizes: { t1: 4, t2: 3 } as Record<string, number>,
  teamRules: { minSize: 3, maxSize: 50, warnBelow: 5 },
};

const invite = (code: string, extra: object = {}) => ({
  code,
  displayCode: `${code.slice(0, 4)}-${code.slice(4)}`,
  url: `https://ileadit.co.uk/invite/${code}`,
  label: null,
  createdAt: null,
  expiresAt: null,
  maxUses: null,
  useCount: 0,
  status: "active",
  ...extra,
});

const refusal = (code: string, reason?: string, message = "engine text") =>
  Object.assign(new Error(message), { code: `functions/${code}`, details: reason ? { reason } : undefined });

const row = (id: string) => within(screen.getByTestId(`team-${id}`));
const createIn = (id: string) => row(id).findByRole("button", { name: /^Create invite link/ });

beforeEach(() => {
  for (const mock of Object.values(engine)) mock.mockReset();
  engine.listInvites.mockReturnValue({ invites: [] });
  writeText.mockReset().mockResolvedValue(undefined);
});

describe("TeamInvitesPanel", () => {
  it("lists each team in order with its name and joined count", async () => {
    render(<TeamInvitesPanel competition={{ ...competition, teamSizes: { t1: 50 } }} />);
    await createIn("t1");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Sales", "Ops"]);
    expect(row("t1").getByText("50 joined")).toBeInTheDocument();
    expect(row("t1").getByText("Full")).toBeInTheDocument();
    expect(row("t2").getByText("Joined count not available")).toBeInTheDocument();
    expect(row("t2").queryByText("Full")).toBeNull();
  });

  it("creates a link for the team on demand, then copies it and shows its QR code", async () => {
    render(<TeamInvitesPanel competition={competition} />);
    const button = await createIn("t2");
    expect(engine.createInvite).not.toHaveBeenCalled();
    engine.createInvite.mockReturnValue({ code: "K7M4PQX2", displayCode: "K7M4-PQX2", url: "x" });
    engine.listInvites.mockReturnValue({ invites: [invite("K7M4PQX2", { label: "Ops", teamId: "t2" })] });
    fireEvent.click(button);

    expect(await row("t2").findByText("ileadit.co.uk/invite/K7M4PQX2")).toBeInTheDocument();
    expect(engine.createInvite).toHaveBeenCalledWith({ competitionId: "comp_1", teamId: "t2", label: "Ops" });
    expect(engine.previewInvite).not.toHaveBeenCalled();
    expect(await createIn("t1")).toBeInTheDocument();

    fireEvent.click(row("t2").getByRole("button", { name: /^Copy link.*for Ops$/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://ileadit.co.uk/invite/K7M4PQX2"));
    fireEvent.click(row("t2").getByRole("button", { name: /^Show QR code.*for Ops$/ }));
    expect(row("t2").getByAltText("QR code for Ops, invite K7M4-PQX2")).toHaveAttribute(
      "src",
      `data:image/png;base64,${btoa("https://ileadit.co.uk/invite/K7M4PQX2")}`,
    );
  });

  it("finds each team's existing link after a reload and ignores revoked and general ones", async () => {
    engine.listInvites.mockReturnValue({
      invites: [
        invite("AAAA2222", { teamId: "t1" }),
        invite("BBBB2222"),
        invite("CCCC2222", { teamId: "t2", status: "revoked" }),
      ],
    });
    render(<TeamInvitesPanel competition={competition} />);
    expect(row("t1").getByText("Checking for a link…")).toBeInTheDocument();
    expect(await row("t1").findByText("ileadit.co.uk/invite/AAAA2222")).toBeInTheDocument();
    expect(await createIn("t2")).toBeInTheDocument();
    expect(screen.getByText("BBBB-2222")).toBeInTheDocument();
    expect(engine.previewInvite).not.toHaveBeenCalled();
  });

  it.each([
    ["a team's button", () => createIn("t1"), { competitionId: "comp_1", teamId: "t1", label: "Sales" }],
    ["the general button", () => screen.findByRole("button", { name: "Create invite link" }), { competitionId: "comp_1" }],
  ])("makes one link when %s is double-clicked", async (_name, find, sent) => {
    let answer: (value: unknown) => void = () => {};
    engine.createInvite.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<TeamInvitesPanel competition={competition} />);
    await createIn("t1");
    const button = await find();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await act(async () => answer({ code: "K7M4PQX2", displayCode: "K7M4-PQX2", url: "x" }));
    expect(engine.createInvite.mock.calls).toEqual([[sent]]);
  });

  it("keeps the label within the engine's limit for a team named in emoji", async () => {
    const teams = [{ id: "t1", name: "🎉".repeat(30), colour: "#1F7A46" }, competition.teams[1]];
    engine.createInvite.mockReturnValue({ code: "K7M4PQX2", displayCode: "K7M4-PQX2", url: "x" });
    render(<TeamInvitesPanel competition={{ ...competition, teams }} />);
    fireEvent.click(await createIn("t1"));
    await waitFor(() => expect(engine.createInvite).toHaveBeenCalledTimes(1));
    expect(engine.createInvite.mock.calls[0][0].label).toBe("🎉".repeat(20));
  });

  it("recovers from a failed list", async () => {
    engine.listInvites.mockImplementationOnce(() => {
      throw refusal("unavailable");
    });
    render(<TeamInvitesPanel competition={competition} />);
    expect(await screen.findByText("We couldn't load the team links.")).toBeInTheDocument();
    expect(row("t1").queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await createIn("t1")).toBeInTheDocument();
  });

  it.each([
    ["resource-exhausted", undefined, /20 active links/],
    ["resource-exhausted", "rate-limited", /wait a while/i],
    ["failed-precondition", "team-unknown", /couldn't find that team/i],
  ])("shows a %s %s refusal on that team's row", async (code, reason, copy) => {
    engine.createInvite.mockImplementation(() => {
      throw refusal(code, reason);
    });
    render(<TeamInvitesPanel competition={competition} />);
    fireEvent.click(await createIn("t1"));
    expect(await row("t1").findByRole("alert")).toHaveTextContent(copy);
    expect(row("t2").queryByRole("alert")).toBeNull();
    expect(await createIn("t1")).toBeEnabled();
  });

  it.each([
    ["team-joins-closed", "competition is not open for joining"],
    [undefined, "competition is not open for invites"],
  ])("shows the locked state when the engine refuses a link with reason %s", async (reason, message) => {
    engine.createInvite.mockImplementation(() => {
      throw refusal("failed-precondition", reason, message);
    });
    render(<TeamInvitesPanel competition={competition} />);
    fireEvent.click(await createIn("t1"));
    expect(await screen.findByText("Teams are locked")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("hints at uneven teams only past a difference of 2", async () => {
    const { rerender } = render(<TeamInvitesPanel competition={{ ...competition, teamSizes: { t1: 5, t2: 3 } }} />);
    await createIn("t1");
    expect(screen.queryByText("Teams differ in size by more than 2")).toBeNull();
    rerender(<TeamInvitesPanel competition={{ ...competition, teamSizes: { t1: 6, t2: 3 } }} />);
    expect(screen.getByText("Teams differ in size by more than 2")).toBeInTheDocument();
    expect(screen.getByText(/Sales has 6 and Ops has 3/)).toBeInTheDocument();
  });

  it("after day 1 shows the locked state, then the links with their use counts and Revoke only", async () => {
    engine.listInvites.mockReturnValue({
      invites: [invite("AAAA2222", { teamId: "t1", label: "Sales", useCount: 9 })],
    });
    engine.revokeInvite.mockReturnValue({ revoked: true });
    render(
      <TeamInvitesPanel
        competition={{ ...competition, status: "active", startDate: "2020-01-04", teamSizes: { t1: 9, t2: 3 } }}
      />,
    );
    expect(screen.getByText("Teams are locked")).toBeInTheDocument();
    expect(screen.getAllByText("Invite link closed")).toHaveLength(2);
    expect(screen.queryByText("Teams differ in size by more than 2")).toBeNull();
    expect(await screen.findByText("AAAA-2222")).toBeInTheDocument();
    expect(screen.getByText("9 joins")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Revoke"]);

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    engine.listInvites.mockReturnValue({ invites: [invite("AAAA2222", { teamId: "t1", status: "revoked" })] });
    fireEvent.click(screen.getByRole("button", { name: "Revoke link" }));
    expect(await screen.findByText("Revoked")).toBeInTheDocument();
    expect(engine.revokeInvite).toHaveBeenCalledWith({ code: "AAAA2222" });
  });

  it("shows the size limits, and marks a team full at the organiser's own maximum", async () => {
    render(
      <TeamInvitesPanel
        competition={{
          ...competition,
          teamSizes: { t1: 10, t2: 9 },
          teamRules: { minSize: 5, maxSize: 10, warnBelow: 5 },
        }}
      />,
    );
    await createIn("t1");
    expect(screen.getByText("Teams of 5 to 10")).toBeInTheDocument();
    expect(row("t1").getByText("Full")).toBeInTheDocument();
    expect(row("t2").queryByText("Full")).toBeNull();
  });

  it("notes a team under 5 only after day 1, and only while the game is on", async () => {
    const sizes = { t1: 4, t2: 5 };
    const { rerender } = render(<TeamInvitesPanel competition={{ ...competition, teamSizes: sizes }} />);
    await createIn("t1");
    expect(screen.queryByText(/Team under/)).toBeNull();

    const running = { ...competition, status: "active" as const, startDate: "2020-01-04", teamSizes: sizes };
    rerender(<TeamInvitesPanel competition={running} />);
    expect(row("t1").getByText("Team under 5.")).toBeInTheDocument();
    expect(row("t1").getByText(/can still play and be ranked/)).toBeInTheDocument();
    expect(row("t2").queryByText(/Team under/)).toBeNull();

    rerender(
      <TeamInvitesPanel competition={{ ...running, teamRules: { minSize: 5, maxSize: 10, warnBelow: 5 } }} />,
    );
    expect(row("t1").getByText(/isn't ranked, because the smallest team size is 5/)).toBeInTheDocument();

    rerender(
      <TeamInvitesPanel competition={{ ...running, teamRules: { minSize: null, maxSize: null, warnBelow: 5 } }} />,
    );
    expect(row("t1").getByText("Team under 5.")).toBeInTheDocument();
    expect(row("t1").queryByText(/ranked/)).toBeNull();

    rerender(<TeamInvitesPanel competition={{ ...running, status: "finished" }} />);
    expect(screen.queryByText(/Team under/)).toBeNull();
  });

  it("locks instead of creating when the page was left open past day 1", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-01-04T12:00:00Z"));
      render(<TeamInvitesPanel competition={{ ...competition, status: "active", startDate: "2027-01-04" }} />);
      const button = await createIn("t1");
      vi.setSystemTime(new Date("2027-01-05T12:00:00Z"));
      fireEvent.click(button);
      expect(screen.getByText("Teams are locked")).toBeInTheDocument();
      expect(engine.createInvite).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
