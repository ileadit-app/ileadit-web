import { describe, expect, it } from "vitest";
import { readShopPreview, type InvitePreviewAvailable } from "./invites";

const BASE: InvitePreviewAvailable = {
  available: true,
  competitionId: "comp1",
  competitionName: "Step Champs",
  description: null,
  startDate: "2027-01-04",
  endDate: "2027-01-10",
  durationDays: 7,
  status: "scheduled",
  dayNumber: null,
  playerCount: 3,
};
const SHOP = {
  code: "bean-26",
  shopName: "Bean There",
  roundNumber: 2,
  roundCount: 3,
  startDay: "2027-01-11",
  endDay: "2027-01-17",
  status: "active",
};

describe("readShopPreview (engine shop block, read defensively)", () => {
  it("returns the shop and the normalised round invite code", () => {
    const out = readShopPreview({ ...BASE, shop: SHOP, inviteCode: "aaaa-2222" });
    expect(out?.inviteCode).toBe("AAAA2222");
    expect(out?.shop).toEqual({ ...SHOP, code: "BEAN26" });
  });
  it("a missing status becomes null", () => {
    const noStatus: Record<string, unknown> = { ...SHOP };
    delete noStatus.status;
    expect(readShopPreview({ ...BASE, shop: noStatus, inviteCode: "AAAA2222" })?.shop.status).toBeNull();
  });
  it.each([
    ["an impossible day", { endDay: "2027-02-31" }],
    ["an overflowing month", { startDay: "2027-13-01" }],
    ["a reversed range", { startDay: "2027-01-17", endDay: "2027-01-11" }],
    ["not a date", { startDay: "<b>soon</b>" }],
    ["the wrong type", { startDay: 20270111 }],
    ["a missing day", { endDay: undefined }],
  ])("bad dates (%s) drop both dates but keep the shop and its code", (_label, bad) => {
    const out = readShopPreview({ ...BASE, shop: { ...SHOP, ...bad }, inviteCode: "AAAA2222" });
    expect(out?.inviteCode).toBe("AAAA2222");
    expect(out?.shop).toMatchObject({ shopName: "Bean There", roundNumber: 2, startDay: null, endDay: null });
  });
  it("no shop block (ordinary invite or older engine) is null", () => {
    expect(readShopPreview(BASE)).toBeNull();
  });
  it("a missing or non-8-character inviteCode is null", () => {
    expect(readShopPreview({ ...BASE, shop: SHOP })).toBeNull();
    expect(readShopPreview({ ...BASE, shop: SHOP, inviteCode: "ABC" })).toBeNull();
  });
  it("a malformed shop block is null, never a partial result", () => {
    expect(readShopPreview({ ...BASE, shop: { ...SHOP, roundNumber: "2" }, inviteCode: "AAAA2222" })).toBeNull();
    expect(readShopPreview({ ...BASE, shop: "BEAN26", inviteCode: "AAAA2222" })).toBeNull();
    expect(readShopPreview({ ...BASE, shop: null, inviteCode: "AAAA2222" })).toBeNull();
  });
});
