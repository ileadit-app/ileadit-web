import { useSyncExternalStore } from "react";

/**
 * Which store button a visitor should see (WEB-INVITE-FALLBACK-1).
 *
 * Detected from the user agent, nothing else: iPhone/iPad/iPod -> the App
 * Store, Android -> Google Play, everything else -> desktop (QR + both
 * badges). iPadOS 13+ reports itself as a Mac, so a "Macintosh" agent with a
 * touch screen counts as iOS.
 */
export type Platform = "ios" | "android" | "desktop";

export function detectPlatform(userAgent: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return "desktop";
}

const noopSubscribe = () => () => {};

/** The server (and the first hydration pass) says "desktop"; the browser then reports its real platform. */
export function usePlatform(): Platform {
  return useSyncExternalStore(
    noopSubscribe,
    () => detectPlatform(navigator.userAgent, navigator.maxTouchPoints),
    () => "desktop",
  );
}
