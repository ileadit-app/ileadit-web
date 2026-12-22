import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ShopInviteLanding } from "./ShopInviteLanding";
import { SHOP_LINKS } from "@/lib/shopLinks";

/**
 * WEB-INVITE-FALLBACK-1: the engine decides, the static list helps an engine
 * that does not know shop codes yet, and nothing unconfirmed ever reads as an
 * invitation. The invitation views are stubbed so this file proves only the
 * decision; the "not available" and error cards are the real ones.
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
  FinishedShop: ({ shopName, roundCount }: { shopName: string | null; roundCount: number | null }) => (
    <div data-testid="finished">
      {String(shopName)}|{String(roundCount)}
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

function expectNoInvitation() {
  expect(screen.queryByTestId("landing")).not.toBeInTheDocument();
  expect(screen.queryByTestId("legacy")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/you've been invited|you're invited/i);
}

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

  it.each([
    ["an engine without shop codes", { available: false }],
    ["the engine's own reason", { available: false, reason: "unavailable" }],
  ])("an unknown code shows 'not available', never an invitation (%s)", async (_label, result) => {
    previewInviteMock.mockResolvedValue({ status: "success", result });
    render(<ShopInviteLanding code="NPE99" />);
    expect(await screen.findByRole("heading", { name: "This invite isn't available" })).toBeInTheDocument();
    expectNoInvitation();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("the engine saying 'unavailable' beats a shop that is still in the static list", async () => {
    previewInviteMock.mockResolvedValue({
      status: "success",
      result: { available: false, reason: "unavailable" },
    });
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByRole("heading", { name: "This invite isn't available" })).toBeInTheDocument();
    expectNoInvitation();
  });

  it("the engine saying 'shop-finished' (it names no shop) shows the finished state", async () => {
    previewInviteMock.mockResolvedValue({
      status: "success",
      result: { available: false, reason: "shop-finished" },
    });
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("finished")).toHaveTextContent("null|null");
  });

  it.each([
    ["a failure outcome", () => Promise.resolve({ status: "failure", failure: { code: "functions/internal" } })],
    ["a thrown call", () => Promise.reject(new Error("offline"))],
  ])("a failed lookup is an error with Try again, never an invitation (%s)", async (_label, fail) => {
    // BEAN26 IS in the static list here: a failed lookup must not use it.
    previewInviteMock.mockImplementationOnce(fail);
    render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load this invite");
    expectNoInvitation();
    expect(errorSpy).toHaveBeenCalled();

    previewInviteMock.mockResolvedValueOnce(engineShop("active"));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("landing")).toHaveTextContent("ENGN3333|Engine Shop|3");
    expect(previewInviteMock).toHaveBeenCalledTimes(2);
  });

  it("an unreadable answer for a shop we don't know is an error, not an invitation", async () => {
    previewInviteMock.mockResolvedValue({ status: "success", result: { ...PREVIEW, shop: "?" } });
    render(<ShopInviteLanding code="NPE99" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load this invite");
    expectNoInvitation();
  });

  it("moving to another shop code shows loading, then that shop, never the previous one", async () => {
    let answerSecond: (value: unknown) => void = () => {};
    previewInviteMock
      .mockResolvedValueOnce(engineShop("active"))
      .mockReturnValueOnce(new Promise((resolve) => (answerSecond = resolve)));
    const { rerender } = render(<ShopInviteLanding code="BEAN26" />);
    expect(await screen.findByTestId("landing")).toHaveTextContent("Engine Shop");

    rerender(<ShopInviteLanding code="CAKE77" />);
    expect(screen.queryByTestId("landing")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading this invite");

    const cake = engineShop("active");
    cake.result.inviteCode = "CAKE4444";
    cake.result.shop.shopName = "Cake Corner";
    answerSecond(cake);
    expect(await screen.findByTestId("landing")).toHaveTextContent("CAKE4444|Cake Corner|3");
    expect(previewInviteMock).toHaveBeenLastCalledWith("CAKE77");
  });

  it("shows a quiet loading state while the engine answers", () => {
    previewInviteMock.mockReturnValue(new Promise(() => {}));
    render(<ShopInviteLanding code="BEAN26" />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading this invite");
  });
});
