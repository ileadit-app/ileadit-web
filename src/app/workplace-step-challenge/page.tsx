import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { HowItWorksSection } from "@/components/marketing/HowItWorksSection";
import { pageMetadata } from "@/lib/seo";
import { APP_STORE_URL, PLAY_STORE_URL } from "@/lib/storeLinks";

export const metadata = pageMetadata({
  title: "Workplace step challenge anyone can win | ileadit",
  description:
    "Run a workplace step challenge where everyone is scored against their own average, not each other's steps. Private to your company, with free pilots in January.",
  path: "/workplace-step-challenge",
});

/**
 * WEB-HONEST-1 applies: claim only what exists today. No team or department
 * competitions, no health or productivity outcomes, and nothing that suggests
 * an employer can see step counts.
 */
const phoneAnswer =
  PLAY_STORE_URL && APP_STORE_URL
    ? "ileadit is on Google Play and the App Store."
    : PLAY_STORE_URL
      ? "ileadit is out now on Android. The iPhone version isn't in the App Store yet, so tell us what phones your colleagues use and we'll plan the timing with you."
      : "Tell us what phones your colleagues use and we'll plan the timing with you.";

const QUESTIONS = [
  {
    q: "Can we see how many steps people take?",
    a: "No. Organisers and other players see points, lives and leaderboard position. A player's step count is only ever shown to that player.",
  },
  {
    q: "Is it fair to people who don't walk much?",
    a: "Yes, that's the point of the game. Each person is scored against their own recent average, so someone who usually walks a little and someone who usually walks a lot both have to beat themselves.",
  },
  {
    q: "Which phones does it work on?",
    a: phoneAnswer,
  },
  {
    q: "What does it cost?",
    a: "We're running up to 3 company pilots in January, and they're free.",
  },
];

export default function WorkplaceStepChallenge() {
  return (
    <>
      <section className="relative overflow-hidden bg-brand-navy text-on-navy-foreground">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-pink/20 blur-3xl"
        />
        <div className="relative mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-24">
          <span className="inline-flex items-center rounded-full border border-on-navy-border bg-white/5 px-3 py-1 text-xs font-bold uppercase tracking-wide text-brand-gold">
            For companies
          </span>
          <h1 className="mt-4 max-w-3xl text-balance text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl">
            A workplace step challenge anyone can win.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-on-navy-muted sm:text-xl">
            Many step challenges reward whoever already walks the most. In
            ileadit, everyone plays against their own average, so the whole
            office has a reason to join in.
          </p>
          <a
            href="mailto:hello@ileadit.co.uk?subject=Company%20pilot"
            className="mt-8 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-gold px-7 text-base font-bold text-brand-navy transition-colors hover:bg-brand-gold/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-gold"
          >
            Ask about a free pilot
            <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        </div>
      </section>

      <section className="bg-background pt-20 sm:pt-28">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-balance text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              The trouble with &ldquo;most steps wins&rdquo;
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              When the most steps wins, the keen walkers can pull ahead early,
              and everyone else may feel there&apos;s little reason to carry on.
            </p>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
              ileadit is a game that requires movement to play, not a fitness
              app. You earn points for reaching 50%, 75% and 100% of your own
              average, and the leaderboard ranks points, never steps.
            </p>
          </div>
        </div>
      </section>

      <HowItWorksSection />

      <section className="bg-background pb-20 sm:pb-28">
        <div className="mx-auto max-w-6xl px-5 sm:px-6">
          <h2 className="text-balance text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
            Questions employers ask
          </h2>
          <dl className="mt-8 grid gap-6 sm:grid-cols-2">
            {QUESTIONS.map(({ q, a }) => (
              <div key={q} className="rounded-3xl border border-border bg-card p-6">
                <dt className="text-lg font-bold text-foreground">{q}</dt>
                <dd className="mt-2 leading-relaxed text-muted-foreground">{a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-muted-foreground">
            See{" "}
            <Link href="/pricing" className="font-bold text-foreground underline underline-offset-4">
              what a pilot includes
            </Link>{" "}
            or read{" "}
            <Link href="/privacy" className="font-bold text-foreground underline underline-offset-4">
              how we look after personal data
            </Link>
            .
          </p>
        </div>
      </section>
    </>
  );
}
