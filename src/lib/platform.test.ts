import { describe, expect, it } from "vitest";
import { detectPlatform } from "./platform";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

describe("detectPlatform", () => {
  it("iPhone and iPad agents are ios", () => {
    expect(detectPlatform(IPHONE)).toBe("ios");
    expect(detectPlatform(IPHONE.replace("iPhone", "iPad"))).toBe("ios");
  });
  it("Android agents are android", () => {
    expect(detectPlatform(ANDROID)).toBe("android");
  });
  it("iPadOS posing as a Mac (touch screen) is ios, a real Mac is desktop", () => {
    expect(detectPlatform(MAC, 5)).toBe("ios");
    expect(detectPlatform(MAC, 0)).toBe("desktop");
  });
  it("everything else is desktop", () => {
    expect(detectPlatform(WINDOWS)).toBe("desktop");
    expect(detectPlatform("")).toBe("desktop");
  });
});
