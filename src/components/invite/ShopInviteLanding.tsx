"use client";

import { useEffect, useState } from "react";
import { InviteCodeLanding } from "./InviteCodeLanding";
import { InviteLanding } from "./InviteLanding";
import { InviteCard } from "./InvitePageShell";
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
 * WEB-INVITE-FALLBACK-1: ask the engine first. `previewInvite` called with a
 * shop code answers (engine `engine/shop-codes-1`) with a `shop` block plus
 * the current round's real `inviteCode`, and that wins over the static
 * `SHOP_LINKS` list. If the engine is not there yet (`available:false`, a
 * failed call, or a response without a usable shop block) we fall back to
 * the static list SILENTLY: no error state, no console noise for the
 * expected "engine doesn't know shop codes yet" case.
 *
 * Whatever the source, the URL stays the shop link (no redirect), so a
 * printed QR keeps working all season.
 */

type ShopState =
  | { status: "loading" }
  | { status: "engine"; shop: ShopRoundInfo; inviteCode: string; preview: InvitePreviewAvailable }
  | { status: "fallback" };

function useShopPreview(code: string): ShopState {
  const [state, setState] = useState<ShopState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    previewInvite(code)
      .then((outcome) => {
        if (cancelled) return;
        if (outcome.status === "success" && outcome.result.available) {
          const parsed = readShopPreview(outcome.result);
          if (parsed) {
            setState({ status: "engine", ...parsed, preview: outcome.result });
            return;
          }
        }
        setState({ status: "fallback" });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "fallback" });
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  return state;
}

export function ShopInviteLanding({ code }: { code: string }) {
  const state = useShopPreview(code);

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
    return <InviteCodeLanding code={state.inviteCode} shop={state.shop} initialPreview={state.preview} />;
  }

  // Engine doesn't know this code (yet): the static shop list decides.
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
      />
    );
  }

  // Not a shop at all: exactly what a 4-7 character code did before shop links.
  return <InviteLanding competitionId={code} />;
}
