import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { InviteCodeLanding } from "./InviteCodeLanding";

/**
 * Covers BUILD item 1's core states for the NEW 8-character invite-code
 * path: available (signed-out, signed-in-not-member with a mid-competition
 * join note, signed-in-already-member), and the ONE uniform unavailable
 * state. `acceptInvite`'s success/error mapping is exercised here too since
 * `JoinInviteCode` lives in this same file.
 *
 * Mocking boundary: `next/link` (plain `<a>`, same as `CompetitionDetail.
 * test.tsx`), `@/context/AuthContext`'s `useUser`, `@/lib/competitionDetail`'s
 * `useOwnMembership`, and the two invite callables (`previewInvite`/
 * `acceptInvite`) from `@/lib/invites` — everything else in that module
 * (`buildInviteUrl`, `formatInviteCodeForDisplay`, `acceptInviteFailureMessage`)
 * is the REAL implementation via `importActual`, so this file is pinning
 * real formatting/copy, not a second mocked copy of it. `qrcode`'s default
 * export is mocked at its own module boundary (jsdom has no real canvas) —
 * see `qrCode.ts`'s own header comment for why that's the right place to
 * mock, not `InviteQrCode` itself.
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

const useUserMock = vi.fn();
vi.mock("@/context/AuthContext", () => ({
  useUser: () => useUserMock(),
}));

const useOwnMembershipMock = vi.fn();
vi.mock("@/lib/competitionDetail", () => ({
  useOwnMembership: (uid: string | null, id: string) => useOwnMembershipMock(uid, id),
}));

const previewInviteMock = vi.fn();
const acceptInviteMock = vi.fn();
vi.mock("@/lib/invites", async () => {
  const actual = await vi.importActual<typeof import("@/lib/invites")>("@/lib/invites");
  return {
    ...actual,
    previewInvite: (code: string) => previewInviteMock(code),
    acceptInvite: (code: string) => acceptInviteMock(code),
  };
});

const CODE = "K7M4PQX2";

const AVAILABLE_ACTIVE = {
  available: true as const,
  competitionId: "comp1",
  competitionName: "Step Champs",
  description: null,
  startDate: "2026-09-15",
  endDate: "2026-09-22",
  durationDays: 7,
  status: "active" as const,
  dayNumber: 3,
  playerCount: 12,
};

beforeEach(() => {
  useUserMock.mockReset();
  useOwnMembershipMock.mockReset();
  previewInviteMock.mockReset();
  acceptInviteMock.mockReset();
});

describe("InviteCodeLanding — preview states", () => {
  it("MUT-INV-1: an unavailable preview renders the ONE uniform message, never a specific reason", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: { available: false } });
    useUserMock.mockReturnValue({ status: "signed-out", user: null });

    render(<InviteCodeLanding code={CODE} />);

    // The body copy names several possible reasons in one uniform sentence
    // (see the component's own comment) — what this test actually pins is
    // that the heading is the single, non-specific "isn't available" title,
    // never a reason-specific heading picked based on the (unknown) cause.
    expect(await screen.findByText("This invite isn't available")).toBeInTheDocument();
  });

  it("MUT-INV-2: a previewInvite failure also lands on the uniform unavailable state", async () => {
    previewInviteMock.mockResolvedValueOnce({
      status: "failure",
      failure: { code: "functions/internal", reason: null, message: "boom", cause: null },
    });
    useUserMock.mockReturnValue({ status: "signed-out", user: null });

    render(<InviteCodeLanding code={CODE} />);

    expect(await screen.findByText("This invite isn't available")).toBeInTheDocument();
  });

  it("with onRetry (a shop link), a failed lookup is an error with Try again, not 'unavailable'", async () => {
    previewInviteMock.mockResolvedValueOnce({
      status: "failure",
      failure: { code: "functions/internal", reason: null, message: "boom", cause: null },
    });
    useUserMock.mockReturnValue({ status: "signed-out", user: null });
    const onRetry = vi.fn();

    render(<InviteCodeLanding code={CODE} onRetry={onRetry} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load this invite");
    expect(screen.queryByText("This invite isn't available")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("MUT-INV-3: signed-out + available shows competition name, the QR for the link, and the open-app link (no sign-in link)", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE });
    useUserMock.mockReturnValue({ status: "signed-out", user: null });

    render(<InviteCodeLanding code={CODE} />);

    expect(await screen.findByText("Step Champs")).toBeInTheDocument();
    expect(await screen.findByAltText(/qr code for https:\/\/ileadit\.co\.uk\/invite\/K7M4PQX2/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Already have ileadit? Open it" })).toHaveAttribute(
      "href",
      "ileadit://invite/K7M4PQX2",
    );
    expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
  });
});

describe("InviteCodeLanding — signed-in, not a member yet", () => {
  beforeEach(() => {
    useUserMock.mockReturnValue({ status: "signed-in", user: { uid: "u1" } });
    useOwnMembershipMock.mockReturnValue({ status: "not-member" });
  });

  it("MUT-INV-4: an active-status preview with a dayNumber shows the mid-competition join note before joining", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE });

    render(<InviteCodeLanding code={CODE} />);

    expect(await screen.findByText(/joining on day 3/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /join competition/i })).toBeInTheDocument();
  });

  it("MUT-INV-5: a successful accept shows the joined confirmation with the returned dayNumber", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE });
    acceptInviteMock.mockResolvedValueOnce({
      status: "success",
      result: { competitionId: "comp1", joined: true, alreadyMember: false, dayNumber: 3 },
    });

    const { fireEvent } = await import("@testing-library/react");
    render(<InviteCodeLanding code={CODE} />);

    const button = await screen.findByRole("button", { name: /join competition/i });
    fireEvent.click(button);

    expect(await screen.findByText(/you joined on day 3/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view competition/i })).toBeInTheDocument();
  });

  it("MUT-INV-6: a join-refused accept failure shows the mapped error, not the generic invite-unavailable copy", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE });
    acceptInviteMock.mockResolvedValueOnce({
      status: "failure",
      failure: {
        kind: "join-refused",
        failure: {
          reason: "not-joinable",
          code: "functions/failed-precondition",
          message: "competition is not open for joining",
          cause: null,
        },
      },
    });

    const { fireEvent } = await import("@testing-library/react");
    render(<InviteCodeLanding code={CODE} />);

    const button = await screen.findByRole("button", { name: /join competition/i });
    fireEvent.click(button);

    expect(await screen.findByRole("alert")).toHaveTextContent(/already under way|finished|left/i);
  });
});

describe("InviteCodeLanding: signed-in dates", () => {
  beforeEach(() => {
    useUserMock.mockReturnValue({ status: "signed-in", user: { uid: "u1" } });
    useOwnMembershipMock.mockReturnValue({ status: "not-member" });
  });

  it("shows a real range", () => {
    render(<InviteCodeLanding code={CODE} initialPreview={AVAILABLE_ACTIVE} />);
    expect(screen.getByText("15 Sept – 22 Sept")).toBeInTheDocument();
  });

  it.each([
    ["an impossible day", { endDate: "2026-09-31" }],
    ["a reversed range", { endDate: "2026-09-01" }],
    ["a missing day", { startDate: null }],
  ])("%s: no date line, the rest of the invite still shows", (_label, bad) => {
    const { container } = render(
      <InviteCodeLanding code={CODE} initialPreview={{ ...AVAILABLE_ACTIVE, ...bad }} />,
    );
    expect(screen.getByRole("heading", { name: "Step Champs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join competition" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Sep|Oct|TBC|Invalid/);
  });
});

describe("InviteCodeLanding — signed-in, already a member", () => {
  it("MUT-INV-7: shows 'already a player' copy and a View competition link, not a Join button", async () => {
    previewInviteMock.mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE });
    useUserMock.mockReturnValue({ status: "signed-in", user: { uid: "u1" } });
    useOwnMembershipMock.mockReturnValue({
      status: "member",
      player: {
        displayName: "u1",
        avatarIndex: null,
        points: 10,
        todayPoints: 1,
        livesRemaining: 3,
        eliminated: false,
        frozenRank: null,
      },
    });

    render(<InviteCodeLanding code={CODE} />);

    await waitFor(() => expect(screen.getByText(/already a player/i)).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /join competition/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view competition/i })).toBeInTheDocument();
  });
});

describe("InviteCodeLanding: moving from one invite to another", () => {
  const OTHER_CODE = "BBBB3333";
  const OTHER = { ...AVAILABLE_ACTIVE, competitionId: "comp2", competitionName: "Lunchtime League" };

  beforeEach(() => {
    useUserMock.mockReturnValue({ status: "signed-out", user: null });
  });

  it("fetched previews: shows loading, not the previous competition, then the new one", async () => {
    let answerSecond: (value: unknown) => void = () => {};
    previewInviteMock
      .mockResolvedValueOnce({ status: "success", result: AVAILABLE_ACTIVE })
      .mockReturnValueOnce(new Promise((resolve) => (answerSecond = resolve)));

    const { rerender } = render(<InviteCodeLanding code={CODE} />);
    expect(await screen.findByText("Step Champs")).toBeInTheDocument();

    rerender(<InviteCodeLanding code={OTHER_CODE} />);
    expect(screen.queryByText("Step Champs")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading this invite");

    answerSecond({ status: "success", result: OTHER });
    expect(await screen.findByText("Lunchtime League")).toBeInTheDocument();
    expect(screen.queryByText("Step Champs")).not.toBeInTheDocument();
  });

  it("a late answer for the previous code is ignored", async () => {
    let answerFirst: (value: unknown) => void = () => {};
    previewInviteMock
      .mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({ status: "success", result: OTHER });

    const { rerender } = render(<InviteCodeLanding code={CODE} />);
    rerender(<InviteCodeLanding code={OTHER_CODE} />);
    expect(await screen.findByText("Lunchtime League")).toBeInTheDocument();

    await act(async () => answerFirst({ status: "success", result: AVAILABLE_ACTIVE }));
    expect(screen.getByText("Lunchtime League")).toBeInTheDocument();
    expect(screen.queryByText("Step Champs")).not.toBeInTheDocument();
  });

  it.each([
    ["another code", OTHER_CODE],
    ["the same code, a newer answer", CODE],
  ])("a new initialPreview replaces the old one at once (%s)", (_label, nextCode) => {
    const { rerender } = render(<InviteCodeLanding code={CODE} initialPreview={AVAILABLE_ACTIVE} />);
    expect(screen.getByText("Step Champs")).toBeInTheDocument();

    rerender(<InviteCodeLanding code={nextCode} initialPreview={OTHER} />);
    expect(screen.getByText("Lunchtime League")).toBeInTheDocument();
    expect(screen.queryByText("Step Champs")).not.toBeInTheDocument();
    expect(previewInviteMock).not.toHaveBeenCalled();
  });

  it("a finished join on one invite does not carry over to the next", async () => {
    useUserMock.mockReturnValue({ status: "signed-in", user: { uid: "u1" } });
    useOwnMembershipMock.mockReturnValue({ status: "not-member" });
    acceptInviteMock.mockResolvedValueOnce({
      status: "success",
      result: { ok: true, competitionId: "comp1", dayNumber: 3 },
    });
    const { rerender } = render(<InviteCodeLanding code={CODE} initialPreview={AVAILABLE_ACTIVE} />);
    fireEvent.click(screen.getByRole("button", { name: "Join competition" }));
    expect(await screen.findByText(/Welcome to Step Champs/)).toBeInTheDocument();

    rerender(<InviteCodeLanding code={OTHER_CODE} initialPreview={OTHER} />);
    expect(screen.queryByText(/Welcome to/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join competition" })).toBeInTheDocument();
  });
});
