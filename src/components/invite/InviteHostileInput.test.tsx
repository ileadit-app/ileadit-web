import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import QRCode from "qrcode";
import { InviteCodeLanding } from "./InviteCodeLanding";
import { ShopInviteLanding } from "./ShopInviteLanding";

/**
 * WEB-INVITE-FALLBACK-1: where the QR really points, and what hostile text
 * does. The whole landing is real; only the callable, sign-in state, store URL
 * and the QR drawing are stand-ins. The QR assertions read what the generator
 * was ASKED to encode, not the image's alt text. The browser check
 * (`e2e/invite-fallback.e2e.cjs`) reads the drawn modules back.
 */

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn() } }));
const useUserMock = vi.fn();
vi.mock("@/context/AuthContext", () => ({ useUser: () => useUserMock() }));
vi.mock("@/lib/competitionDetail", () => ({ useOwnMembership: () => ({ status: "not-member" }) }));
const previewInviteMock = vi.fn();
vi.mock("@/lib/invites", async () => {
  const actual = await vi.importActual<typeof import("@/lib/invites")>("@/lib/invites");
  return { ...actual, previewInvite: (code: string) => previewInviteMock(code) };
});
const PLAY = "https://play.google.com/store/apps/details?id=test.ileadit";
vi.mock("@/lib/storeLinks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storeLinks")>("@/lib/storeLinks");
  return { ...actual, PLAY_STORE_URL: "https://play.google.com/store/apps/details?id=test.ileadit", APP_STORE_URL: null };
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

const SHOP_LINK = "https://ileadit.co.uk/invite/BEAN26";
const INVITE_LINK = "https://ileadit.co.uk/invite/AAAA2222";
const APP_LINK = "ileadit://invite/AAAA2222";

const HOSTILE = [
  ["a script tag", `<script>window.__pwned = 1</script>`],
  ["an image handler", `<img src=x onerror="window.__pwned = 1">`],
  ["quotes that close an attribute", `"' onclick="window.__pwned = 1" x='`],
  ["a path climb", `../../competitions/new?x=1#y`],
  ["a script link", `javascript:window.__pwned = 1`],
  ["a very long word", "W".repeat(5000)],
] as const;

function answer(text: string, status = "active", shopCode = "BEAN26") {
  return {
    status: "success",
    result: {
      available: true,
      competitionId: "comp1",
      competitionName: text,
      description: text,
      startDate: "2027-01-11",
      endDate: "2027-01-17",
      durationDays: 7,
      status: "active",
      dayNumber: 2,
      playerCount: 5,
      inviteCode: "AAAA2222",
      shop: {
        code: shopCode,
        shopName: text,
        roundNumber: 2,
        roundCount: 3,
        startDay: "2027-01-11",
        endDay: "2027-01-17",
        status,
      },
    },
  };
}

function asVisitor(ua: string, signedIn = false) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
  useUserMock.mockReturnValue(
    signedIn ? { status: "signed-in", user: { uid: "u1" } } : { status: "signed-out", user: null },
  );
}

/** Every link on the page, minus the site's own fixed ones. */
function inviteHrefs(container: HTMLElement) {
  return [...container.querySelectorAll("a")]
    .map((a) => a.getAttribute("href"))
    .filter((href) => href !== "/" && href !== PLAY)
    .sort();
}
function qrInputs() {
  return [...new Set(vi.mocked(QRCode.toDataURL).mock.calls.map(([value]) => value as unknown as string))];
}
function expectInert(container: HTMLElement) {
  expect(container.querySelectorAll("script, iframe, [onerror], [onclick], img[src='x']")).toHaveLength(0);
  expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
}

beforeEach(() => {
  previewInviteMock.mockReset();
  vi.mocked(QRCode.toDataURL as unknown as () => Promise<string>).mockReset().mockResolvedValue("data:image/png;base64,stub");
});
afterEach(() => {
  vi.restoreAllMocks();
});

const playLink = (code: string) => `${PLAY}&referrer=invite%3D${code}`;

describe("the QR encodes the page's own link", () => {
  it("a shop link: the shop URL, not the round's invite code", async () => {
    asVisitor(DESKTOP);
    previewInviteMock.mockResolvedValue(answer("The Bean Counter"));
    render(<ShopInviteLanding code="bean26" />);
    await waitFor(() => expect(qrInputs()).toEqual([SHOP_LINK]));
  });

  it("an ordinary invite, signed out", async () => {
    asVisitor(DESKTOP);
    previewInviteMock.mockResolvedValue(answer("Step Champs"));
    render(<InviteCodeLanding code="aaaa-2222" />);
    await waitFor(() => expect(qrInputs()).toEqual([INVITE_LINK]));
  });

  it("an ordinary invite, signed in", async () => {
    asVisitor(DESKTOP, true);
    previewInviteMock.mockResolvedValue(answer("Step Champs"));
    render(<InviteCodeLanding code="aaaa-2222" />);
    await waitFor(() => expect(qrInputs()).toEqual([INVITE_LINK]));
  });
});

describe.each(HOSTILE)("hostile shop name, competition name and prize: %s", (_label, text) => {
  it.each([
    ["iPhone", IPHONE, [APP_LINK], []],
    ["Android", ANDROID, [playLink("BEAN26"), APP_LINK], []],
    ["desktop", DESKTOP, [playLink("BEAN26"), APP_LINK], [SHOP_LINK]],
  ])("signed out on %s: plain text, links unchanged", async (_name, ua, hrefs, qr) => {
    asVisitor(ua);
    previewInviteMock.mockResolvedValue(answer(text));
    const { container } = render(<ShopInviteLanding code="BEAN26" />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toContain(text);
    expect(screen.getByTestId("invite-prize").textContent).toContain(text);
    expectInert(container);
    expect(inviteHrefs(container)).toEqual([...hrefs].sort());
    await waitFor(() => expect(qrInputs()).toEqual(qr));
  });

  it("signed in: plain text, links unchanged", async () => {
    asVisitor(DESKTOP, true);
    previewInviteMock.mockResolvedValue(answer(text));
    const { container } = render(<ShopInviteLanding code="BEAN26" />);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(text);
    expect(screen.getByTestId("shop-round-line").textContent).toContain(text);
    expectInert(container);
    expect(inviteHrefs(container)).toEqual([APP_LINK]);
    await waitFor(() => expect(qrInputs()).toEqual([INVITE_LINK]));
  });

  it("rounds finished: plain text, no invite links", async () => {
    asVisitor(ANDROID);
    previewInviteMock.mockResolvedValue(answer(text, "finished"));
    const { container } = render(<ShopInviteLanding code="BEAN26" />);
    await screen.findByRole("heading", { name: "This shop's rounds have finished" });
    expect(container.textContent).toContain(text);
    expectInert(container);
    expect(inviteHrefs(container)).toEqual([]);
  });
});

describe("hostile code in the link", () => {
  it.each([`"BEAN26"`, `../BEAN26`, `<BEAN26>`, `BEAN26?#/..`])(
    "shop link %s: every link and the QR use the plain code",
    async (code) => {
      asVisitor(DESKTOP);
      // The engine's echo of the code is not trusted either.
      previewInviteMock.mockResolvedValue(answer("The Bean Counter", "active", "../<script>"));
      const { container } = render(<ShopInviteLanding code={code} />);
      await screen.findByRole("heading", { level: 1 });
      expect(inviteHrefs(container)).toEqual([playLink("BEAN26"), APP_LINK].sort());
      await waitFor(() => expect(qrInputs()).toEqual([SHOP_LINK]));
      expectInert(container);
    },
  );

  it.each([`"AAAA2222"`, `../AAAA2222`, `<AAAA>/2222`])(
    "invite link %s: every link and the QR use the plain code",
    async (code) => {
      asVisitor(DESKTOP);
      previewInviteMock.mockResolvedValue(answer("Step Champs"));
      const { container } = render(<InviteCodeLanding code={code} />);
      await screen.findByRole("heading", { level: 1 });
      expect(inviteHrefs(container)).toEqual([playLink("AAAA2222"), APP_LINK].sort());
      await waitFor(() => expect(qrInputs()).toEqual([INVITE_LINK]));
      expectInert(container);
    },
  );
});
