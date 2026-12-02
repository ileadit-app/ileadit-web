import { describe, expect, it } from "vitest";
import {
  DURATION_OUT_OF_RANGE_MESSAGE,
  isDurationDaysInRange,
  isStartTimeInPast,
} from "./competitionScheduleRules";

describe("isStartTimeInPast", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  it("rejects a strictly past instant, accepts now and the future", () => {
    expect(isStartTimeInPast(new Date("2026-12-01T09:59:59Z"), now)).toBe(true);
    expect(isStartTimeInPast(new Date("2026-12-01T10:00:00Z"), now)).toBe(false);
    expect(isStartTimeInPast(new Date("2026-12-02T10:00:00Z"), now)).toBe(false);
  });
});

describe("isDurationDaysInRange", () => {
  it("accepts whole numbers 1 to 90 only", () => {
    for (const ok of [1, 7, 90]) expect(isDurationDaysInRange(ok)).toBe(true);
    for (const bad of [0, -1, 91, 1.5, Number.NaN, Infinity]) expect(isDurationDaysInRange(bad)).toBe(false);
  });
  it("the message names both limits", () => {
    expect(DURATION_OUT_OF_RANGE_MESSAGE).toContain("1 to 90");
  });
});
