import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FinishedShop, PosterSignedOut, ShopRoundLine } from "./PosterInvite";
import type { InvitePreviewAvailable } from "@/lib/invites";
import type { ShopRoundInfo } from "@/lib/shopLinks";

/**
 * WEB-INVITE-FALLBACK-1: the signed-out poster view. Real components, real
 * platform detection (the user agent is faked), real copy helpers. Only the
 * QR canvas and `storeLinks` URLs are stand-ins (same getter trick as
 * `storeLinks.test.tsx`).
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

const urls = vi.hoisted(() => ({ play: null as string | null, app: null as string | null }));
vi.mock("@/lib/storeLinks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storeLinks")>("@/lib/storeLinks");
  return {
    ...actual,
    get PLAY_STORE_URL() {
      return urls.play;
    },
    get APP_STORE_URL() {
      return urls.app;
    },
  };
});

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const DESKTOP =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const PLAY = "https://play.google.com/store/apps/details?id=test.ileadit";
const APPLE = "https://apps.apple.com/app/id000";

const PREVIEW: InvitePreviewAvailable = {
  available: true,
  competitionId: "comp1",
  competitionName: "Bean Counter Weekly",
  description: "Win a free coffee",
  startDate: "2027-01-11",
  endDate: "2027-01-17",
  durationDays: 7,
  status: "active",
  dayNumber: 2,
  playerCount: 12,
};
const SHOP: ShopRoundInfo = {
  code: "BEAN26",
  shopName: "The Bean Counter",
  roundNumber: 2,
  roundCount: 3,
  startDay: "2027-01-11",
  endDay: "2027-01-17",
  status: "active",
};

function asUserAgent(ua: string) {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(ua);
}
function view() {
  return render(<PosterSignedOut code="AAAA2222" preview={PREVIEW} shop={SHOP} />);
}

beforeEach(() => {
  urls.play = PLAY;
  urls.app = null;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("PosterSignedOut: content shared by every platform", () => {
  it("shows the shop and round line, the prize and the player count", () => {
    asUserAgent(IPHONE);
    view();
    expect(screen.getByTestId("shop-round-line")).toHaveTextContent(
      "Round 2 of 3 · Mon 11 to Sun 17 Jan",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The Bean Counter");
    expect(screen.getByText("This round's prize")).toBeInTheDocument();
    expect(screen.getByTestId("invite-prize")).toHaveTextContent("Win a free coffee");
    expect(screen.getByTestId("invite-player-count")).toHaveTextContent("12 players in this round");
  });

  it.each([
    ["no dates", null, null],
    ["an impossible day", "2027-01-11", "2027-02-31"],
    ["a reversed range", "2027-01-17", "2027-01-11"],
  ])("%s: the page shows without the date line, never a wrong date", (_label, startDay, endDay) => {
    for (const ua of [IPHONE, DESKTOP]) {
      asUserAgent(ua);
      const { unmount } = render(
        <PosterSignedOut code="AAAA2222" preview={PREVIEW} shop={{ ...SHOP, startDay, endDay }} />,
      );
      expect(screen.getByTestId("shop-round-line").textContent).toBe("Round 2 of 3");
      expect(screen.getByTestId("invite-prize")).toBeInTheDocument();
      unmount();
    }
    render(<ShopRoundLine shop={{ ...SHOP, startDay, endDay }} />);
    expect(screen.getByTestId("shop-round-line").textContent).toBe("The Bean Counter · Round 2 of 3");
  });

  it("an ordinary invite with bad dates also shows without them", () => {
    asUserAgent(IPHONE);
    render(<PosterSignedOut code="AAAA2222" preview={{ ...PREVIEW, endDate: "2027-02-31" }} />);
    expect(screen.getByRole("region", { name: "Competition" }).textContent).toBe(
      "Bean Counter WeeklyWin a free coffee12 players in this competition",
    );
  });

  it("one player is a player; no prize and no count means no ticket and no line", () => {
    asUserAgent(IPHONE);
    const { unmount } = render(
      <PosterSignedOut code="AAAA2222" preview={{ ...PREVIEW, playerCount: 1 }} shop={SHOP} />,
    );
    expect(screen.getByTestId("invite-player-count")).toHaveTextContent("1 player in this round");
    unmount();
    render(
      <PosterSignedOut
        code="AAAA2222"
        preview={{ ...PREVIEW, description: null, playerCount: null }}
        shop={SHOP}
      />,
    );
    expect(screen.queryByText("This round's prize")).not.toBeInTheDocument();
    expect(screen.queryByTestId("invite-player-count")).not.toBeInTheDocument();
  });

  it("the old 'Already playing? Sign in' line is gone on phone and desktop", () => {
    for (const ua of [IPHONE, ANDROID, DESKTOP]) {
      asUserAgent(ua);
      const { unmount } = view();
      expect(screen.queryByText(/already playing/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /sign in/i })).not.toBeInTheDocument();
      unmount();
    }
  });

  it("has the three steps and the scan-any-day note", () => {
    asUserAgent(ANDROID);
    const { container } = view();
    // jsdom does not model preflight's list demotion: check the attribute itself.
    const steps = container.querySelector("ol");
    expect(steps).toHaveAttribute("role", "list");
    expect(steps).toHaveTextContent("Get the app");
    expect(steps).toHaveTextContent("Sign up (16+)");
    expect(steps).toHaveTextContent("You're in this week's round");
    expect(
      screen.getByText("Scan the poster any day and you join this week's round. Days before you join score 0."),
    ).toBeInTheDocument();
  });

  it("never uses the word fitness", () => {
    asUserAgent(IPHONE);
    const { container } = view();
    expect(container.textContent).not.toMatch(/fitness/i);
  });
});

describe("PosterSignedOut: iPhone", () => {
  beforeEach(() => asUserAgent(IPHONE));

  it("with no App Store listing: 'Coming soon', no dead link, no Play badge, code panel stays", () => {
    view();
    const comingSoon = screen.getByTestId("app-store-coming-soon");
    expect(comingSoon).toHaveTextContent("Coming soon to the App Store");
    expect(comingSoon.closest("a, button")).toBeNull();
    expect(comingSoon.querySelector("a, button")).toBeNull();
    expect(screen.queryByRole("link", { name: "Get it on Google Play" })).not.toBeInTheDocument();
    expect(screen.getByTestId("invite-code")).toHaveTextContent("BEAN26");
  });

  it("with a listing: exactly one store button, the official App Store badge with its alt text", () => {
    urls.app = APPLE;
    view();
    expect(screen.getByRole("link", { name: "Download on the App Store" })).toHaveAttribute("href", APPLE);
    expect(screen.getByAltText("Download on the App Store")).toHaveAttribute(
      "src",
      "/badges/app-store-badge.svg",
    );
    expect(screen.queryByAltText("Get it on Google Play")).not.toBeInTheDocument();
  });

  it("Open it uses the app deep link with the round's real invite code", () => {
    view();
    expect(screen.getByRole("link", { name: "Already have ileadit? Open it" })).toHaveAttribute(
      "href",
      "ileadit://invite/AAAA2222",
    );
  });

  it("Copy code copies the plain code and announces Copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    view();
    fireEvent.click(screen.getByRole("button", { name: /copy code/i }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("BEAN26");
    expect(screen.getByRole("status")).toHaveTextContent("Copied");
  });

  it("a refused clipboard says so in words", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    view();
    fireEvent.click(screen.getByRole("button", { name: /copy code/i }));
    expect(await screen.findByText(/couldn't copy/i)).toBeInTheDocument();
    expect(screen.queryByText("Copied")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy code" })).toBeInTheDocument();
  });
});

describe("PosterSignedOut: Android", () => {
  beforeEach(() => asUserAgent(ANDROID));

  it("shows ONE button, the official Google Play badge, and no code panel", () => {
    view();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute(
      "href",
      `${PLAY}&referrer=invite%3DBEAN26`,
    );
    expect(screen.getByAltText("Get it on Google Play")).toHaveAttribute(
      "src",
      "/badges/google-play-badge.png",
    );
    expect(screen.queryByAltText("Download on the App Store")).not.toBeInTheDocument();
    expect(screen.queryByTestId("invite-code")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Already have ileadit? Open it" })).toBeInTheDocument();
  });

  it("the Play link carries the page's own code: an ordinary invite sends its invite code", () => {
    render(<PosterSignedOut code="k7m4-pqx2" preview={PREVIEW} />);
    const href = screen.getByRole("link", { name: "Get it on Google Play" }).getAttribute("href")!;
    expect(href).toBe(`${PLAY}&referrer=invite%3DK7M4PQX2`);
    expect(new URL(href).searchParams.get("referrer")).toBe("invite=K7M4PQX2");
  });

  it("with no Play listing: words, never a dead button", () => {
    urls.play = null;
    view();
    expect(screen.queryByRole("link", { name: "Get it on Google Play" })).not.toBeInTheDocument();
    expect(screen.queryByAltText("Get it on Google Play")).not.toBeInTheDocument();
  });
});

describe("PosterSignedOut: desktop", () => {
  beforeEach(() => asUserAgent(DESKTOP));

  it("shows the QR of the shop link plus both badges and the Open-it link, no code panel", async () => {
    urls.app = APPLE;
    view();
    expect(await screen.findByAltText("QR code for https://ileadit.co.uk/invite/BEAN26")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download on the App Store" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toBeInTheDocument();
    expect(screen.getByText("ileadit.co.uk/invite/BEAN26")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Already have ileadit? Open it" })).toHaveAttribute(
      "href",
      "ileadit://invite/AAAA2222",
    );
    expect(screen.queryByTestId("invite-code")).not.toBeInTheDocument();
  });

  it("with no App Store listing yet, the App Store slot says Coming soon next to the Play badge", () => {
    view();
    expect(screen.getByTestId("app-store-coming-soon")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute(
      "href",
      `${PLAY}&referrer=invite%3DBEAN26`,
    );
  });

  it("with no listing at all, words only: no badge, no coming-soon pill", () => {
    urls.play = null;
    view();
    expect(screen.queryByTestId("app-store-coming-soon")).not.toBeInTheDocument();
    expect(screen.queryByAltText("Get it on Google Play")).not.toBeInTheDocument();
  });

  it("without a shop, the QR encodes the invite's own link", async () => {
    render(<PosterSignedOut code="AAAA2222" preview={PREVIEW} />);
    expect(await screen.findByAltText("QR code for https://ileadit.co.uk/invite/AAAA2222")).toBeInTheDocument();
    expect(screen.queryByTestId("shop-round-line")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Bean Counter Weekly");
    expect(screen.getByText("Win a free coffee")).toBeInTheDocument();
    expect(screen.queryByText(/prize/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("invite-player-count")).toHaveTextContent("12 players in this competition");
    expect(screen.getByText("You're in the competition")).toBeInTheDocument();
    expect(screen.getByText("You can join on any day. Days before you join score 0.")).toBeInTheDocument();
  });
});

describe("FinishedShop", () => {
  it("says the rounds are over and still offers the game, with the visitor's own badge", () => {
    asUserAgent(ANDROID);
    render(<FinishedShop shopName="The Bean Counter" roundCount={3} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("This shop's rounds have finished");
    expect(screen.getByText(/All 3 rounds at The Bean Counter are done\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Play anyway" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute("href", PLAY);
    expect(screen.queryByTestId("app-store-coming-soon")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Look for other competitions" })).toHaveAttribute("href", "/");
  });

  it("reads properly when the engine doesn't name the shop", () => {
    asUserAgent(ANDROID);
    render(<FinishedShop shopName={null} roundCount={null} />);
    expect(screen.getByText(/^The rounds are done\. Thanks for stopping by/)).toBeInTheDocument();
  });

  it("does not say 'All 1 rounds', and a computer gets both stores", () => {
    asUserAgent(DESKTOP);
    render(<FinishedShop shopName="The Bean Counter" roundCount={1} />);
    expect(screen.getByText(/The rounds at The Bean Counter are done\./)).toBeInTheDocument();
    expect(screen.getByTestId("app-store-coming-soon")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toBeInTheDocument();
  });
});
