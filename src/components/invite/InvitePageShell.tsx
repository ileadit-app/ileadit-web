import { LogoMark } from "@/components/brand/Logo";

/**
 * Building blocks of the full-screen navy `/invite/*` page
 * (WEB-INVITE-FALLBACK-1, approved mock-up b_m1JIAn02qQX).
 */

/** Gold on navy, for every link and button that sits on the navy page. */
export const NAVY_FOCUS =
  "focus-visible:outline-4 focus-visible:outline-offset-0 focus-visible:outline-brand-gold";

/** The real mark plus the name, at the mock-up's size (36px mark, 24px name). */
export function InviteWordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark className="h-9 w-9 shrink-0" />
      <span className="text-2xl font-extrabold tracking-tight">ileadit</span>
    </span>
  );
}

/**
 * States the mock-up doesn't draw (loading, unavailable, signed-in join,
 * old-style links) keep their content, on a white card in the navy page.
 */
export function InviteCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-lg px-5 pb-8 pt-6 sm:py-16">
      <div className="rounded-[28px] bg-white text-foreground shadow-[0_6px_0_0_rgba(0,0,0,0.25)]">
        {children}
      </div>
    </div>
  );
}
