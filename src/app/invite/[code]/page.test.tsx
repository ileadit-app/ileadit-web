import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import InvitePage from "./page";
import { SHOP_LINKS } from "@/lib/shopLinks";

/**
 * Pins the routing split: an 8-character code (any separators/case) renders
 * `InviteCodeLanding`; a genuine competition ID renders the legacy
 * `InviteLanding` with the raw `code` value as `competitionId`; anything
 * unrecognised is "not available". Both real components are stubbed here; this file only
 * proves the routing decision, not either component's own rendering (that's
 * `InviteCodeLanding.test.tsx` / `InviteLanding.test.tsx`'s job).
 *
 * `params` is a `Promise`, read via React's `use()` inside the real page
 * component — that suspends on first render even for an already-resolved
 * promise. The render itself (not just the assertion) must happen inside an
 * `await act(async () => { ... })` for the resolution to actually flush in
 * this jsdom harness — `findBy*`'s own internal polling was NOT sufficient
 * (confirmed by a throwaway repro before writing this file: `render()`
 * outside `act`, followed by `await screen.findByTestId(...)`, left the
 * Suspense fallback on screen indefinitely). Reuse this `act`-wrapped-render
 * shape for any future test of a page using `use(params)` directly.
 */

vi.mock("@/components/invite/InviteLanding", () => ({
  InviteLanding: ({ competitionId }: { competitionId: string }) => (
    <div data-testid="legacy-landing">{competitionId}</div>
  ),
}));

vi.mock("@/components/invite/InviteCodeLanding", async () => {
  const { ShopRoundLine } = await vi.importActual<typeof import("@/components/invite/PosterInvite")>(
    "@/components/invite/PosterInvite",
  );
  return {
    InviteCodeLanding: ({
      code,
      shop,
    }: {
      code: string;
      shop?: import("@/lib/shopLinks").ShopRoundInfo;
    }) => (
      <div data-testid="code-landing">
        {code}
        {shop ? <ShopRoundLine shop={shop} /> : null}
      </div>
    ),
  };
});

// WEB-INVITE-FALLBACK-1: a shop code asks the engine first. These routing tests
// model "engine does not know shop codes yet" (silent fallback to the static list).
vi.mock("@/lib/invites", async () => {
  const actual = await vi.importActual<typeof import("@/lib/invites")>("@/lib/invites");
  return {
    ...actual,
    previewInvite: vi.fn().mockResolvedValue({ status: "success", result: { available: false } }),
  };
});

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** Fixture shop (the real SHOP_LINKS is empty). One long-running round so the
 * test does not depend on today's date; date logic lives in shopLinks.test.ts. */
const FIXTURE_SHOP = {
  code: "BEAN26",
  shopName: "Bean There",
  timeZone: "Europe/London" as const,
  rounds: [{ startDate: "2020-01-06", endDate: "2099-12-31", inviteCode: "AAAA2222" }],
};

async function renderPage(code: string) {
  await act(async () => {
    render(
      <Suspense fallback={<div data-testid="route-suspense-fallback" />}>
        <InvitePage params={Promise.resolve({ code })} />
      </Suspense>,
    );
  });
}

describe("/invite/[code] — routing split", () => {
  it("MUT-ROUTE-1: an 8-character code renders InviteCodeLanding", async () => {
    await renderPage("K7M4-PQX2");
    expect(screen.getByTestId("code-landing")).toHaveTextContent("K7M4-PQX2");
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
  });

  it.each([
    ["a space", "K7M4%20PQX2"],
    ["quotes", "%22K7M4PQX2%22"],
    ["a path climb", "..%2FK7M4PQX2"],
  ])("a percent-encoded 8-character code is decoded before it is recognised (%s)", async (_label, segment) => {
    await renderPage(segment);
    expect(screen.getByTestId("code-landing")).toHaveTextContent("K7M4");
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
  });

  it("MUT-ROUTE-2: a 20-character Firestore competition ID renders the legacy InviteLanding", async () => {
    const legacyId = "aBcDeFgHiJkLmNoPqRsT";
    await renderPage(legacyId);
    expect(screen.getByTestId("legacy-landing")).toHaveTextContent(legacyId);
    expect(screen.queryByTestId("code-landing")).not.toBeInTheDocument();
  });

  it("the other competition-ID shape, open-yyyy-MM-dd, also renders the legacy InviteLanding", async () => {
    await renderPage("open-2027-01-11");
    expect(screen.getByTestId("legacy-landing")).toHaveTextContent("open-2027-01-11");
  });

  it.each([
    ["too short", "ABC"],
    ["9 characters", "K7M4PQX29"],
    ["19 characters", "aBcDeFgHiJkLmNoPqRs"],
    ["21 characters", "aBcDeFgHiJkLmNoPqRsTu"],
    ["20 characters, one a dash", "aBcDeFgHiJ-LmNoPqRsT"],
    ["not a date", "open-tomorrow-9"],
    ["a script tag", encodeURIComponent("BEAN26\"><script>alert(1)</script>")],
    ["a script tag, not encoded", "<script>alert(1)</script>"],
    ["a path climb", encodeURIComponent("../../competitions/new")],
    ["a legacy ID with a path climb", encodeURIComponent("../aBcDeFgHiJkLmNoPqRsT")],
    ["a malformed escape", "%E0%A4%A"],
    ["very long", "A".repeat(5000)],
  ])("a link that is no kind of code is 'not available', never an invitation (%s)", async (_label, code) => {
    await renderPage(code);
    expect(screen.getByRole("heading", { name: "This invite isn't available" })).toBeInTheDocument();
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
    expect(screen.queryByTestId("code-landing")).not.toBeInTheDocument();
  });
});

describe("/invite/[code] — shop links (WEB-SHOP-LINK)", () => {
  beforeEach(() => {
    SHOP_LINKS.push(FIXTURE_SHOP);
  });
  afterEach(() => {
    SHOP_LINKS.length = 0;
  });

  it("a shop code renders InviteCodeLanding with the round's invite code, plus the round line", async () => {
    await renderPage("bean26");
    expect(await screen.findByTestId("code-landing")).toHaveTextContent("AAAA2222");
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
    expect(screen.getByTestId("shop-round-line")).toHaveTextContent(
      "Bean There · Round 1 of 1, 6 Jan to 31 Dec",
    );
  });

  it("a shop code with a stray encoded quote is still that shop, not an 8-character code", async () => {
    await renderPage("BEAN26%22");
    expect(await screen.findByTestId("shop-round-line")).toHaveTextContent("Bean There");
  });

  it("an 8-character invite still renders InviteCodeLanding with that code, and no shop line", async () => {
    await renderPage("K7M4-PQX2");
    expect(screen.getByTestId("code-landing")).toHaveTextContent("K7M4-PQX2");
    expect(screen.queryByTestId("shop-round-line")).not.toBeInTheDocument();
  });

  it("a 20-character ID still renders the legacy InviteLanding with the raw ID", async () => {
    await renderPage("aBcDeFgHiJkLmNoPqRsT");
    expect(screen.getByTestId("legacy-landing")).toHaveTextContent("aBcDeFgHiJkLmNoPqRsT");
    expect(screen.queryByTestId("shop-round-line")).not.toBeInTheDocument();
  });

  it("an unknown 4-7 character code is 'not available': it never reaches the legacy path", async () => {
    await renderPage("NPE99");
    expect(await screen.findByRole("heading", { name: "This invite isn't available" })).toBeInTheDocument();
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
  });

  it("after the last round: the finished page, no landing", async () => {
    SHOP_LINKS.length = 0;
    SHOP_LINKS.push({
      ...FIXTURE_SHOP,
      rounds: [{ startDate: "2020-01-06", endDate: "2020-01-12", inviteCode: "AAAA2222" }],
    });
    await renderPage("BEAN26");
    expect(
      await screen.findByRole("heading", { name: "This shop's rounds have finished" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/rounds at Bean There are done/)).toBeInTheDocument();
    expect(screen.queryByTestId("code-landing")).not.toBeInTheDocument();
    expect(screen.queryByTestId("legacy-landing")).not.toBeInTheDocument();
  });
});
