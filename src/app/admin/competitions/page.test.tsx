import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AdminCompetitionsPage, { metadata } from "./page";

/**
 * Pins the strict admin gate of /admin/competitions (WEB-MANAGE-COMPS-1) and
 * the list, through the real page, ProtectedRoute, ManageCompetitionsGate,
 * useStrictAdmin and the read layer.
 *
 * Only the boundaries are mocked: the auth context, the Firebase SDK getters,
 * `firebase/auth`'s token listener and `firebase/firestore`. The load-bearing
 * assertion in every non-admin case is that Firestore was never touched.
 */

const useUserMock = vi.fn();
vi.mock("@/context/AuthContext", () => ({ useUser: () => useUserMock() }));

const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => "/admin/competitions",
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/firebase", () => ({
  getFirebaseAuth: () => ({}),
  getFirebaseDb: () => ({}),
}));

let tokenListener: ((u: unknown) => void) | null = null;
vi.mock("firebase/auth", () => ({
  onIdTokenChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    tokenListener = cb;
    return () => {};
  },
}));

const getDocsMock = vi.fn();
const getDocMock = vi.fn();
const collectionMock = vi.fn((...args: unknown[]) => ({ kind: "collection", path: args.slice(1).join("/") }));
const docMock = vi.fn((...args: unknown[]) => ({ kind: "doc", path: args.slice(1).join("/") }));
const queryMock = vi.fn((...args: unknown[]) => ({ kind: "query", source: args[0] }));
vi.mock("firebase/firestore", () => ({
  collection: (...a: unknown[]) => collectionMock(...a),
  doc: (...a: unknown[]) => docMock(...a),
  query: (...a: unknown[]) => queryMock(...a),
  getDocs: (...a: unknown[]) => getDocsMock(...a),
  getDoc: (...a: unknown[]) => getDocMock(...a),
}));

function firestoreCalls(): number {
  return (
    getDocsMock.mock.calls.length +
    getDocMock.mock.calls.length +
    collectionMock.mock.calls.length +
    docMock.mock.calls.length +
    queryMock.mock.calls.length
  );
}

function userWith(getIdTokenResult: (force?: boolean) => Promise<{ claims: Record<string, unknown> }>) {
  return { uid: "user-1", getIdTokenResult: vi.fn(getIdTokenResult) };
}

function signedIn(user: ReturnType<typeof userWith>) {
  useUserMock.mockReturnValue({ status: "signed-in", user });
}

const ts = (iso: string) => ({ toMillis: () => Date.parse(iso) });

/** Three competitions, deliberately stored out of order. */
const DOCS: Array<{ id: string; data: Record<string, unknown> }> = [
  {
    id: "old-finished",
    data: {
      name: "Spring Stroll",
      status: "finished",
      startDate: "2026-03-02",
      startTime: ts("2026-03-02T09:00:00Z"),
      createdAt: ts("2026-02-01T10:00:00Z"),
      durationDays: 14,
      playerCount: 31,
      timeZone: "Europe/London",
      creatorId: "SECRET-UID-1",
      email: "secret@example.com",
      todaySteps: 12345,
    },
  },
  {
    id: "new-scheduled",
    data: {
      name: "Winter Warmers",
      status: "scheduled",
      startDate: "2099-12-12",
      startTime: ts("2099-12-12T09:00:00Z"),
      createdAt: ts("2026-11-20T10:00:00Z"),
      durationDays: 7,
      playerCount: 4,
      inviteOnly: true,
      timeZone: "Europe/London",
    },
  },
  {
    id: "mid-running",
    data: {
      name: "Autumn Trek",
      status: "active",
      hidden: true,
      startDate: "2026-10-01",
      startTime: ts("2026-10-01T09:00:00Z"),
      createdAt: ts("2026-09-15T10:00:00Z"),
      durationDays: 30,
      playerCount: 12,
      timeZone: "Europe/London",
    },
  },
];

function serveCompetitions(docs = DOCS) {
  getDocsMock.mockResolvedValue({ docs: docs.map((d) => ({ id: d.id, data: () => d.data })) });
}

beforeEach(() => {
  useUserMock.mockReset();
  replaceMock.mockReset();
  getDocsMock.mockReset();
  getDocMock.mockReset();
  collectionMock.mockClear();
  docMock.mockClear();
  queryMock.mockClear();
  tokenListener = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const DENIED = "This account doesn't have admin access";

describe("/admin/competitions: strict admin gate", () => {
  it("signed out: redirects to /login with a way back, shows nothing, reads nothing", async () => {
    useUserMock.mockReturnValue({ status: "signed-out", user: null });
    render(<AdminCompetitionsPage />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login?redirect=%2Fadmin%2Fcompetitions"));
    expect(screen.queryByRole("heading", { name: "Manage competitions" })).not.toBeInTheDocument();
    expect(firestoreCalls()).toBe(0);
  });

  it("no read before the gate: while the admin check is pending nothing is read", async () => {
    let release: (v: { claims: Record<string, unknown> }) => void = () => {};
    const user = userWith(() => new Promise((resolve) => (release = resolve)));
    signedIn(user);
    serveCompetitions();
    render(<AdminCompetitionsPage />);

    await waitFor(() => expect(user.getIdTokenResult).toHaveBeenCalled());
    expect(screen.getByText("Checking your access…")).toBeInTheDocument();
    expect(firestoreCalls()).toBe(0);

    await act(async () => release({ claims: { admin: true } }));
    await screen.findByRole("heading", { name: "Manage competitions" });
    expect(firestoreCalls()).toBeGreaterThan(0);
  });

  it("creator-claim only (canCreateCompetitions): denied, with no Firestore request", async () => {
    signedIn(userWith(async () => ({ claims: { canCreateCompetitions: true } })));
    serveCompetitions();
    render(<AdminCompetitionsPage />);

    expect(await screen.findByRole("heading", { name: DENIED })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Manage competitions" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to your dashboard/i })).toHaveAttribute("href", "/dashboard");
    expect(firestoreCalls()).toBe(0);
  });

  it("admin claim that is not exactly true (string, 1) is denied", async () => {
    for (const admin of ["true", 1, "yes"]) {
      useUserMock.mockReset();
      signedIn(userWith(async () => ({ claims: { admin } })));
      const { unmount } = render(<AdminCompetitionsPage />);
      await screen.findByRole("heading", { name: DENIED });
      expect(firestoreCalls()).toBe(0);
      unmount();
    }
  });

  it("plain signed-in player: denied, no Firestore request", async () => {
    signedIn(userWith(async () => ({ claims: {} })));
    render(<AdminCompetitionsPage />);

    await screen.findByRole("heading", { name: DENIED });
    expect(firestoreCalls()).toBe(0);
  });

  it("token error fails closed: denied, no Firestore request", async () => {
    signedIn(
      userWith(async () => {
        throw new Error("network down");
      }),
    );
    render(<AdminCompetitionsPage />);

    await screen.findByRole("heading", { name: DENIED });
    expect(firestoreCalls()).toBe(0);
  });

  it("admin: forces a token refresh and reads only competitions/*", async () => {
    const user = userWith(async () => ({ claims: { admin: true } }));
    signedIn(user);
    serveCompetitions();
    render(<AdminCompetitionsPage />);

    await screen.findByRole("heading", { name: "Manage competitions" });
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true);
    await screen.findByRole("table");

    const paths = [
      ...collectionMock.mock.calls.map((c) => c.slice(1).join("/")),
      ...docMock.mock.calls.map((c) => c.slice(1).join("/")),
    ];
    expect(new Set(paths)).toEqual(new Set(["competitions"]));
    expect(getDocMock).not.toHaveBeenCalled();
  });

  it("a claim revoked mid-session closes the page", async () => {
    signedIn(userWith(async () => ({ claims: { admin: true } })));
    serveCompetitions();
    render(<AdminCompetitionsPage />);
    await screen.findByRole("heading", { name: "Manage competitions" });

    // First call is the cached token: ignored.
    await act(async () => tokenListener?.({ uid: "user-1", getIdTokenResult: async () => ({ claims: {} }) }));
    expect(screen.getByRole("heading", { name: "Manage competitions" })).toBeInTheDocument();

    await act(async () => tokenListener?.({ uid: "user-1", getIdTokenResult: async () => ({ claims: {} }) }));
    await screen.findByRole("heading", { name: DENIED });
    expect(screen.queryByRole("heading", { name: "Manage competitions" })).not.toBeInTheDocument();
  });
});

describe("/admin/competitions: not public", () => {
  it("is marked noindex, nofollow", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("/admin/competitions: the list", () => {
  async function renderList(docs = DOCS) {
    signedIn(userWith(async () => ({ claims: { admin: true } })));
    serveCompetitions(docs);
    render(<AdminCompetitionsPage />);
    return await screen.findByRole("table");
  }

  it("lists every competition newest first, with status, start date, length, members and entry", async () => {
    const table = await renderList();
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);

    // Newest first by creation time.
    expect(within(rows[0]).getByRole("button", { name: "Edit Winter Warmers" })).toBeInTheDocument();
    expect(within(rows[1]).getByRole("button", { name: "Edit Autumn Trek" })).toBeInTheDocument();
    expect(within(rows[2]).getByRole("button", { name: "Edit Spring Stroll" })).toBeInTheDocument();

    expect(rows[0]).toHaveTextContent("Not started");
    expect(rows[0]).toHaveTextContent("12 Dec 2099");
    expect(rows[0]).toHaveTextContent("7 days");
    expect(rows[0]).toHaveTextContent("Invite only");
    const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
    expect(cells(rows[0])[4]).toBe("4");

    expect(rows[1]).toHaveTextContent("Running");
    expect(rows[1]).toHaveTextContent("Hidden");
    expect(rows[1]).toHaveTextContent("Open");

    expect(rows[2]).toHaveTextContent("Finished");
    expect(rows[2]).toHaveTextContent("14 days");
    expect(cells(rows[2])[4]).toBe("31");
    expect(screen.getByRole("heading", { name: /All competitions \(3\)/ })).toBeInTheDocument();
  });

  it("shows no uid, email or step figure anywhere on the page", async () => {
    await renderList();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("SECRET-UID-1");
    expect(text).not.toContain("secret@example.com");
    expect(text).not.toContain("12345");
    expect(text).not.toMatch(/steps/i);
  });

  it("the table sits in a positioned, horizontally scrolling wrapper (360px safety)", async () => {
    const table = await renderList();
    const wrapper = table.parentElement as HTMLElement;
    expect(wrapper.className).toContain("overflow-x-auto");
    expect(wrapper.className).toContain("relative");
  });

  it("an empty collection says so, and a failed read is an error, not an empty list", async () => {
    signedIn(userWith(async () => ({ claims: { admin: true } })));
    getDocsMock.mockResolvedValue({ docs: [] });
    const first = render(<AdminCompetitionsPage />);
    expect(await screen.findByText("There are no competitions yet.")).toBeInTheDocument();
    first.unmount();

    getDocsMock.mockReset();
    getDocsMock.mockRejectedValue({ code: "permission-denied" });
    render(<AdminCompetitionsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn't load the competitions");
    expect(screen.queryByText("There are no competitions yet.")).not.toBeInTheDocument();
  });

  it("links to the usage page, and a row opens that competition's editor", async () => {
    const table = await renderList();
    expect(screen.getByRole("link", { name: /usage numbers/i })).toHaveAttribute("href", "/admin/usage");

    fireEvent.click(within(table).getByRole("button", { name: "Edit Winter Warmers" }));
    expect(await screen.findByRole("heading", { name: "Edit Winter Warmers" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /back to the list/i }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("Refresh reads the collection again", async () => {
    await renderList();
    const before = getDocsMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() => expect(getDocsMock.mock.calls.length).toBe(before + 1));
  });
});
