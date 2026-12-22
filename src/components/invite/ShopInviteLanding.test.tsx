import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ShopInviteLanding } from "./ShopInviteLanding";
import { SHOP_LINKS } from "@/lib/shopLinks";

/**
 * WEB-INVITE-FALLBACK-1: engine first, static list as a SILENT fallback.
 * The landings are stubbed so this file proves only the decision.
 */

vi.mock("./InviteLanding", () => ({
  InviteLanding: ({ competitionId }: { competitionId: string }) => (
    <div data-testid="legacy">{competitionId}</div>
  ),
}));
vi.mock("./InviteCodeLanding", () => ({
  InviteCodeLanding: ({
    code,
    shop,
  }: {
    code: string;
    shop?: { shopName: string; roundNumber: number };
  }) => (
    <div data-testid="landing">
      {code}|{shop?.shopName}|{shop?.roundNumber}
    </div>
  ),
}));
vi.mock("./PosterInvite", () => ({
  FinishedShop: ({ shopName, roundCount }: { shopName: string; roundCount: number }) => (
    <div data-testid="finished">
      {shopName}|{roundCount}
    </div>
  ),
}));

const previewInviteMock = vi.fn();
vi.mock("@/lib/invites", async () => {
  const actual = await vi.importActual<typeof import("@/lib/invites")>("@/lib/invites");
  return { ...actual, previewInvite: (code: string) => previewInviteMock(code) };
});

const PREVIEW = {
  available: true,
  competitionId: "comp1",
  competitionName: "Step Champs",
  description: null,
  startDate: "2027-01-11",
  endDate: "2027-01-17",
  durationDays: 7,
  status: "active",
  dayNumber: 2,
  playerCount: 5,
};
const engineShop = (status: string | null) => ({
  status: "success",
  result: {
    ...PREVIEW,
    inviteCode: "ENGN3333",
    shop: {
      code: "BEAN26",
      shopName: "Engine Shop",
      roundNumber: 3,
      roundCount: 4,
      startDay: "2027-01-11",
      endDay: "2027-01-17",
      status,
    },
  },
});
const STATIC_SHOP = {
  code: "BEAN26",
  shopName: "Static Shop",
  timeZone: "Europe/London" as const,
  rounds: [{ startDate: "2020-01-06", endDate: "2099-12-31", inviteCode: "STAT2222" }],
};

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  previewInviteMock.mockReset();
  SHOP_LINKS.push(STATIC_SHOP);
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  SHOP_LINKS.length = 0;
  vi.restoreAllMocks();
});

describe("ShopInviteLanding", () => {
  it("asks the engine with the shop code and PREFERS its shop block and round invite code", async () => {
    previewInviteMock.mockResolvedValue(engineShop("active"));
    render(<ShopInviteLanding code="bean26" />);
    expect(await screen.findByTestId("landing")).toHaveTextContent("ENGN3333|Engine Shop|3");
    expect(previewInviteMock).toHaveBeenCalledWith("bean26");
    expect(screen.queryByText(/Static Shop/)).not.toBeInTheDocument();
  });

  it("an engine shop with status finished shows the finished state", async () => {
    previewInviteMock.mockResolvedValue(engineShop("finished"));
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("finished")).toHaveTextContent("Engine Shop|4");
  });

  it("available:false falls back silently to the static list", async () => {
    previewInviteMock.mockResolvedValue({ status: "success", result: { available: false } });
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("landing")).toHaveTextContent("STAT2222|Static Shop|1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("a thrown call falls back silently too", async () => {
    previewInviteMock.mockRejectedValue(new Error("offline"));
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("landing")).toHaveTextContent("STAT2222|Static Shop|1");
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("an engine answer without a usable shop block falls back to the static list", async () => {
    previewInviteMock.mockResolvedValue({ status: "success", result: { ...PREVIEW, shop: { shopName: 1 } } });
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("landing")).toHaveTextContent("STAT2222|Static Shop|1");
  });

  it("static list, after the last round, shows the finished state", async () => {
    SHOP_LINKS.length = 0;
    SHOP_LINKS.push({
      ...STATIC_SHOP,
      rounds: [{ startDate: "2020-01-06", endDate: "2020-01-12", inviteCode: "STAT2222" }],
    });
    previewInviteMock.mockResolvedValue({ status: "success", result: { available: false } });
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("finished")).toHaveTextContent("Static Shop|1");
  });

  it("an unknown 4-7 character code reaches the legacy landing unchanged", async () => {
    previewInviteMock.mockResolvedValue({ status: "success", result: { available: false } });
    render(<ShopInviteLanding code="NOPE99" />);
    expect(await screen.findByTestId("legacy")).toHaveTextContent("NOPE99");
  });

  it("shows a quiet loading state while the engine answers", () => {
    previewInviteMock.mockReturnValue(new Promise(() => {}));
    render(<ShopInviteLanding code="BEAN26" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading this invite");
  });
});
