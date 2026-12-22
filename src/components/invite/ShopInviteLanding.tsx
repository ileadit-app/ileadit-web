"use client";

import { useEffect, useState } from "react";
import { InviteCodeLanding } from "./InviteCodeLanding";
import { InviteCard } from "./InvitePageShell";
import { GenericErrorInvite, UnavailableInvite } from "./InviteStates";
import { FinishedShop } from "./PosterInvite";
import {
  normalizeInviteCodeInput,
  previewInvite,
  readShopPreview,
  type InvitePreviewAvailable,
} from "@/lib/invites";
import { resolveShopRound, type ShopRoundInfo } from "@/lib/shopLinks";

/**
 * `/invite/<SHOP CODE>` (4 to 7 characters), e.g. the poster QR `BEAN26`.
 *
 * WEB-INVITE-FALLBACK-1: the engine decides (`previewInvite` with the shop
 * code; contract: engine `docs/invites/CLIENT-CONTRACT-SHOP-CODES.md`):
 *
 * - a `shop` block plus the round's real `inviteCode` -> the invitation;
 * - `reason: "shop-finished"` -> the shop's rounds are over;
 * - `reason: "unavailable"` -> not available. This beats the static list;
 * - `available: false` with no reason (an engine from before shop codes), or
 *   an answer with no readable shop block -> the static `SHOP_LINKS` list, and
 *   if the shop is not in it either, not available / an error;
 * - the lookup FAILED (network or engine error) -> an error with "Try again".
 *
 * Only the first case, or a shop in our own static list, may ever read as an
 * invitation. A 4-7 character code never reaches the legacy competition-ID
 * page. The URL stays the shop link (no redirect), so a printed QR keeps
 * working all season.
 */

type ShopState =
  | { status: "loading" }
  | { status: "engine"; shop: ShopRoundInfo; inviteCode: string; preview: InvitePreviewAvailable }
  | { status: "finished" }
  | { status: "unavailable" }
  | { status: "failed" }
  /** Ask the static list; `otherwise` is what to show when it has no such shop. */
  | { status: "static"; otherwise: "unavailable" | "failed" };

async function lookUpShop(code: string): Promise<ShopState> {
  try {
    const outcome = await previewInvite(code);
    if (outcome.status === "failure") {
      console.error("[ShopInviteLanding] previewInvite failed", outcome.failure);
      return { status: "failed" };
    }
    const { result } = outcome;
    if (!result.available) {
      if (result.reason === "shop-finished") return { status: "finished" };
      if (result.reason === "unavailable") return { status: "unavailable" };
      return { status: "static", otherwise: "unavailable" };
    }
    const parsed = readShopPreview(result);
    return parsed
      ? { status: "engine", ...parsed, preview: result }
      : { status: "static", otherwise: "failed" };
  } catch (error) {
    console.error("[ShopInviteLanding] previewInvite threw unexpectedly", error);
    return { status: "failed" };
  }
}

function useShopLookup(code: string): ShopState {
  const [state, setState] = useState<ShopState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    void lookUpShop(code).then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, [code]);

  return state;
}

export function ShopInviteLanding({ code }: { code: string }) {
  const [attempt, setAttempt] = useState(0);
  // A new key (another code, or "Try again") is a fresh lookup that starts from
  // "loading", so one shop's answer is never shown under another shop's link.
  return (
    <ShopInviteAttempt
      key={`${normalizeInviteCodeInput(code)}|${attempt}`}
      code={code}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function ShopInviteAttempt({ code, onRetry }: { code: string; onRetry: () => void }) {
  const state = useShopLookup(code);

  if (state.status === "loading") {
    return (
      <InviteCard>
        <div className="px-5 py-12 text-center" role="status" aria-live="polite">
          <div className="mx-auto h-10 w-10 animate-pulse rounded-full bg-muted" />
          <div className="mx-auto mt-4 h-7 w-56 animate-pulse rounded-full bg-muted" />
          <span className="sr-only">Loading this invite…</span>
        </div>
      </InviteCard>
    );
  }

  if (state.status === "engine") {
    if (state.shop.status === "finished") {
      return <FinishedShop shopName={state.shop.shopName} roundCount={state.shop.roundCount} />;
    }
    return (
      <InviteCodeLanding
        code={state.inviteCode}
        // The link the visitor is on, not the engine's echo of it, is what the
        // page shares onwards (QR, copied code, store link).
        shop={{ ...state.shop, code: normalizeInviteCodeInput(code) }}
        initialPreview={state.preview}
      />
    );
  }

  if (state.status === "finished") return <FinishedShop shopName={null} roundCount={null} />;

  if (state.status === "static") {
    const resolved = resolveShopRound(code, new Date());

    if (resolved.kind === "finished") {
      return <FinishedShop shopName={resolved.shopName} roundCount={resolved.totalRounds} />;
    }

    if (resolved.kind === "round") {
      return (
        <InviteCodeLanding
          code={resolved.inviteCode}
          shop={{
            code: normalizeInviteCodeInput(code),
            shopName: resolved.shopName,
            roundNumber: resolved.roundNumber,
            roundCount: resolved.totalRounds,
            startDay: resolved.startDate,
            endDay: resolved.endDate,
            status: null,
          }}
          onRetry={onRetry}
        />
      );
    }
  }

  const failed = state.status === "failed" || (state.status === "static" && state.otherwise === "failed");
  return <InviteCard>{failed ? <GenericErrorInvite onRetry={onRetry} /> : <UnavailableInvite />}</InviteCard>;
}
