"use client";

import { use } from "react";
import { InviteLanding } from "@/components/invite/InviteLanding";
import { InviteCodeLanding } from "@/components/invite/InviteCodeLanding";
import { ShopInviteLanding } from "@/components/invite/ShopInviteLanding";
import { isEightCharacterInviteCode, normalizeInviteCodeInput } from "@/lib/invites";
import { SHOP_CODE_MAX_LENGTH, SHOP_CODE_MIN_LENGTH } from "@/lib/shopLinks";

/**
 * `/invite/[code]` — the invite landing page. This route serves THREE code
 * spaces. WEB-SHOP-LINK adds the first, checked BEFORE the length split:
 *
 * - **4 to 7 characters** → a SHOP code (`src/lib/shopLinks.ts`), e.g.
 *   `/invite/BEAN26`. Resolves to that shop's current weekly round and
 *   renders `InviteCodeLanding` for that round's real invite code. The URL
 *   stays the shop link (no redirect) so the printed QR keeps working all
 *   season. An unknown 4–7 character code is "not a shop" and falls through
 *   to the existing behaviour below (the legacy path, which shows its own
 *   not-found state), exactly as before. Shop codes can never be 8 or 20
 *   characters, so they cannot shadow the two spaces below.
 *
 * As of WEB-INV-1, the other two code spaces are, distinguished purely by normalised
 * length (see `isEightCharacterInviteCode`, `src/lib/invites.ts`):
 *
 * - **8 characters** → a real `invites/{CODE}` document (engine ticket
 *   INV-1, Ivor — NOT deployed as of 2026-09-21) → `InviteCodeLanding.tsx`,
 *   built against `previewInvite`/`acceptInvite`.
 * - **Anything else (in practice, always 20)** → the LEGACY path, where
 *   `code` is literally a raw `competitions/{id}` document ID (see
 *   `InviteLanding.tsx`'s own header comment for the full history) →
 *   unchanged, still `InviteLanding.tsx`.
 *
 * Firestore auto-generated IDs are always exactly 20 alphanumeric
 * characters, so stripping non-alphanumerics (which `isEightCharacterInvite
 * Code` does internally) never coincidentally turns one into 8 — this
 * length check is a reliable, sufficient discriminator without needing to
 * know anything about the invite code alphabet itself. Existing
 * `/invite/<competitionId>` links MUST keep working exactly as before —
 * this routing split is additive, not a replacement.
 *
 * Deliberately NOT wrapped in `<ProtectedRoute>` for either branch
 * (contrast `/competitions/[id]/page.tsx`) — most people who land here have
 * never signed in, and the point of this page is to greet them with an
 * explanation and a way in, not bounce them straight to `/login` with no
 * context. Both landing components render their own signed-out state.
 */
export default function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);

  // 4 to 7 characters: a shop poster code. `ShopInviteLanding` asks the engine
  // first, falls back to the static shop list, and (for a code that is not a
  // shop at all) to the legacy path below, exactly as before.
  const normalizedLength = normalizeInviteCodeInput(code).length;
  if (normalizedLength >= SHOP_CODE_MIN_LENGTH && normalizedLength <= SHOP_CODE_MAX_LENGTH) {
    return <ShopInviteLanding code={code} />;
  }

  if (isEightCharacterInviteCode(code)) {
    return <InviteCodeLanding code={code} />;
  }

  return <InviteLanding competitionId={code} />;
}
