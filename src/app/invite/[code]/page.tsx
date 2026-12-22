"use client";

import { use } from "react";
import { InviteLanding } from "@/components/invite/InviteLanding";
import { InviteCodeLanding } from "@/components/invite/InviteCodeLanding";
import { InviteCard } from "@/components/invite/InvitePageShell";
import { UnavailableInvite } from "@/components/invite/InviteStates";
import { ShopInviteLanding } from "@/components/invite/ShopInviteLanding";
import {
  isEightCharacterInviteCode,
  isLegacyCompetitionId,
  normalizeInviteCodeInput,
} from "@/lib/invites";
import { SHOP_CODE_MAX_LENGTH, SHOP_CODE_MIN_LENGTH } from "@/lib/shopLinks";

/**
 * Next hands a client page the segment still percent-encoded, so "K7M4 PQX2"
 * arrives as "K7M4%20PQX2" and the "20" would count as two code characters.
 */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment; // A stray "%": classify it as typed.
  }
}

/**
 * `/invite/[code]` — the invite landing page. One route, three code spaces
 * that cannot overlap (lengths are after stripping separators):
 *
 * - **4 to 7 characters** → a SHOP code from a poster, e.g. `BEAN26`
 *   (`ShopInviteLanding`). The engine says which round is on; the URL stays
 *   the shop link so the printed QR keeps working all season.
 * - **8 characters** → a real `invites/{CODE}` document (`InviteCodeLanding`).
 * - **a genuine competition ID** → the LEGACY link, recognised by its exact
 *   shape (`isLegacyCompetitionId`): 20 letters/digits, or `open-yyyy-MM-dd`.
 *   Existing `/invite/<competitionId>` links keep working (`InviteLanding`).
 *
 * Anything else is a mistyped or made-up link: "This invite isn't available".
 * `InviteLanding` greets every signed-out visitor with "You've been invited"
 * before anything has been checked, so an unrecognised code must never get there.
 *
 * Deliberately NOT wrapped in `<ProtectedRoute>` (contrast
 * `/competitions/[id]/page.tsx`) — most people who land here have never
 * signed in, and the point of this page is to greet them with an explanation
 * and a way in, not bounce them straight to `/login` with no context. The
 * landing components render their own signed-out state.
 */
export default function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const code = decodeSegment(use(params).code);

  const normalizedLength = normalizeInviteCodeInput(code).length;
  if (normalizedLength >= SHOP_CODE_MIN_LENGTH && normalizedLength <= SHOP_CODE_MAX_LENGTH) {
    return <ShopInviteLanding code={code} />;
  }

  if (isEightCharacterInviteCode(code)) {
    return <InviteCodeLanding code={code} />;
  }

  if (isLegacyCompetitionId(code)) {
    return <InviteLanding key={code} competitionId={code} />;
  }

  return (
    <InviteCard>
      <UnavailableInvite />
    </InviteCard>
  );
}
