import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FinishedShop, PosterSignedOut } from "./PosterInvite";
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
      "The Bean Counter · Round 2 of 3, 11 Jan to 17 Jan",
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Bean Counter Weekly");
    expect(screen.getByTestId("invite-prize")).toHaveTextContent("Win a free coffee");
    expect(screen.getByTestId("invite-player-count")).toHaveTextContent("12 players joined");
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
      screen.getByText("Scan any day and you join this week's round. Days before you join score 0."),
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
    expect(screen.getByTestId("app-store-coming-soon")).toHaveTextContent("Coming soon to the App Store");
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
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      "ileadit://invite/AAAA2222",
    );
  });

  it("Copy code copies the plain code and announces Copied", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    view();
    fireEvent.click(screen.getByRole("button", { name: /copy code/i }));
    const copied = await screen.findByText("Copied");
    expect(writeText).toHaveBeenCalledWith("BEAN26");
    expect(copied).toHaveAttribute("role", "status");
  });

  it("a refused clipboard says so in words", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    view();
    fireEvent.click(screen.getByRole("button", { name: /copy code/i }));
    expect(await screen.findByText(/couldn't copy/i)).toBeInTheDocument();
  });
});

describe("PosterSignedOut: Android", () => {
  beforeEach(() => asUserAgent(ANDROID));

  it("shows ONE button, the official Google Play badge, and no code panel", () => {
    view();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute("href", PLAY);
    expect(screen.getByAltText("Get it on Google Play")).toHaveAttribute(
      "src",
      "/badges/google-play-badge.png",
    );
    expect(screen.queryByAltText("Download on the App Store")).not.toBeInTheDocument();
    expect(screen.queryByTestId("invite-code")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open it" })).toBeInTheDocument();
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

  it("shows the QR of the shop link plus both badges, no Open-it link, no code panel", async () => {
    urls.app = APPLE;
    view();
    expect(await screen.findByAltText("QR code for https://ileadit.co.uk/invite/BEAN26")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download on the App Store" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open it" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("invite-code")).not.toBeInTheDocument();
  });

  it("with no App Store listing yet, the App Store slot says Coming soon next to the Play badge", () => {
    view();
    expect(screen.getByTestId("app-store-coming-soon")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get it on Google Play" })).toBeInTheDocument();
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
    expect(screen.getByText("You can join on any day. Days before you join score 0.")).toBeInTheDocument();
  });
});

describe("FinishedShop", () => {
  it("says the rounds are over and still offers the game", () => {
    render(<FinishedShop shopName="The Bean Counter" />);
    expect(
      screen.getByRole("heading", {
        name: "The Bean Counter's ileadit rounds have finished. Thanks for playing!",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get the game anyway" })).toHaveAttribute("href", "/download");
    expect(screen.getByRole("link", { name: "Look for other competitions" })).toHaveAttribute("href", "/");
  });
});
