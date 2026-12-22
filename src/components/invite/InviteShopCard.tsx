import { Store, Trophy, Users } from "lucide-react";
import { formatWeekdayRange } from "@/lib/competitionDates";
import type { InvitePreviewAvailable } from "@/lib/invites";
import type { ShopRoundInfo } from "@/lib/shopLinks";

/**
 * The white card at the top of the invite page (approved mock-up
 * b_m1JIAn02qQX, `shop-card.tsx`).
 *
 * The shop tile always shows a generic shop icon: we never guess the kind of
 * shop from its name.
 */
const CARD =
  "rounded-[28px] bg-white p-4 text-left text-brand-navy shadow-[0_6px_0_0_rgba(0,0,0,0.25)]";
const TILE = "flex size-14 shrink-0 items-center justify-center rounded-2xl";

export function ShopTile({ muted = false }: { muted?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`${TILE} ${muted ? "bg-brand-navy/15 text-brand-navy/60" : "bg-brand-coral text-white"}`}
    >
      <Store className="size-7" />
    </div>
  );
}

/** Gold ticket with the two notches cut out of its sides. */
function PrizeTicket({ prize }: { prize: string }) {
  return (
    <div className="relative mt-4 overflow-hidden rounded-2xl bg-brand-gold px-4 py-4">
      <span aria-hidden="true" className="absolute -left-3 top-1/2 size-6 -translate-y-1/2 rounded-full bg-white" />
      <span aria-hidden="true" className="absolute -right-3 top-1/2 size-6 -translate-y-1/2 rounded-full bg-white" />
      <div className="flex items-center gap-3 px-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-widest">This round&apos;s prize</p>
          <p
            data-testid="invite-prize"
            className="text-balance text-[26px] font-extrabold leading-[1.1] tracking-tight [overflow-wrap:anywhere]"
          >
            {prize}
          </p>
        </div>
        <Trophy className="size-9 shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}

function PlayerCount({ count, where }: { count: number | null; where: "round" | "competition" }) {
  if (count === null) return null;
  return (
    <p data-testid="invite-player-count" className="mt-3 flex items-center gap-2 px-1 pb-1 text-sm font-bold">
      <Users className="size-4" aria-hidden="true" />
      {count} {count === 1 ? "player" : "players"} in this {where}
    </p>
  );
}

const TITLE =
  "text-balance text-[22px] font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere]";

export function InviteShopCard({
  preview,
  shop,
}: {
  preview: InvitePreviewAvailable;
  shop?: ShopRoundInfo;
}) {
  if (shop) {
    const dates = formatWeekdayRange(shop.startDay, shop.endDay);
    return (
      <section aria-label="Shop and prize" className={CARD}>
        <div className="flex items-center gap-3 px-1 pt-1">
          <ShopTile />
          <div className="min-w-0">
            <h1 className={TITLE}>{shop.shopName}</h1>
            <p data-testid="shop-round-line" className="text-sm font-semibold text-brand-navy/75">
              Round {shop.roundNumber} of {shop.roundCount}
              {dates ? ` · ${dates}` : ""}
            </p>
          </div>
        </div>
        {preview.description ? <PrizeTicket prize={preview.description} /> : null}
        <PlayerCount count={preview.playerCount} where="round" />
      </section>
    );
  }

  // An ordinary 8-character invite: a competition, not a shop. Its description
  // is not known to be a prize, so it is plain text and never a gold ticket.
  const dates = formatWeekdayRange(preview.startDate, preview.endDate);
  return (
    <section aria-label="Competition" className={CARD}>
      <div className="flex items-center gap-3 px-1 pt-1">
        <div aria-hidden="true" className={`${TILE} bg-brand-coral text-white`}>
          <Trophy className="size-7" />
        </div>
        <div className="min-w-0">
          <h1 className={TITLE}>{preview.competitionName ?? "You've been invited to play"}</h1>
          {dates ? <p className="text-sm font-semibold text-brand-navy/75">{dates}</p> : null}
        </div>
      </div>
      {preview.description ? (
        <p className="mt-3 px-1 text-[15px] font-medium leading-relaxed text-brand-navy/80 [overflow-wrap:anywhere]">
          {preview.description}
        </p>
      ) : null}
      <PlayerCount count={preview.playerCount} where="competition" />
    </section>
  );
}
