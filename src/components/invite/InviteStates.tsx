import Link from "next/link";
import { AlertCircle } from "lucide-react";

/**
 * The "there is no invitation to show" cards, shared by every `/invite/[code]`
 * branch. Neither ever says "You've been invited": that wording is only for a
 * link the engine (or a real competition document) has confirmed.
 */

export const CTA_CLASSES =
  "flex h-12 w-full max-w-xs items-center justify-center rounded-full border border-[rgba(25,47,95,0.15)] bg-brand-gold px-6 text-base font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:border-transparent disabled:bg-cta-disabled disabled:text-cta-disabled-foreground";

export const SECONDARY_CTA_CLASSES =
  "flex h-12 w-full max-w-xs items-center justify-center rounded-full border border-brand-navy/30 bg-card px-6 text-base font-bold text-brand-navy transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy";

/**
 * BUILD item 1's "ONE uniform 'This invite isn't available' state" —
 * deliberately says nothing more specific than this (no "revoked" vs.
 * "expired" vs. "wrong code" distinction), matching exactly what
 * `previewInvite` itself is willing to reveal to an unauthenticated
 * visitor.
 */
export function UnavailableInvite() {
  return (
    <div className="mx-auto max-w-lg px-5 py-12 text-center sm:px-6">
      <AlertCircle className="mx-auto size-8 text-destructive" aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-extrabold text-foreground">This invite isn&apos;t available</h1>
      <p className="mt-2 text-base text-muted-foreground">
        This link may have been revoked, expired, run out of uses, or point to a competition
        that&apos;s no longer open to new joins. Double-check it with whoever sent it.
      </p>
      <div className="mt-6 flex justify-center">
        <Link href="/" className={CTA_CLASSES}>
          Back to ileadit
        </Link>
      </div>
    </div>
  );
}

/** We could not find out: a network or engine error. With `onRetry`, asks again. */
export function GenericErrorInvite({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="mx-auto max-w-lg px-5 py-12 text-center sm:px-6" role="alert">
      <AlertCircle className="mx-auto size-8 text-destructive" aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-extrabold text-foreground">We couldn&apos;t load this invite</h1>
      <p className="mt-2 text-base text-muted-foreground">
        Something went wrong talking to ileadit.{" "}
        {onRetry ? "Check your connection and try again." : "Try reloading the page."}
      </p>
      <div className="mt-6 flex flex-col items-center gap-3">
        {onRetry ? (
          <button type="button" onClick={onRetry} className={CTA_CLASSES}>
            Try again
          </button>
        ) : null}
        <Link href="/" className={onRetry ? SECONDARY_CTA_CLASSES : CTA_CLASSES}>
          Back to ileadit
        </Link>
      </div>
    </div>
  );
}
