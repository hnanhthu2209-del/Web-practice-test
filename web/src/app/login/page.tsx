// The only page a signed-out visitor can reach (src/proxy.ts redirects
// everything else here per PRD §4.1: Google login is required for all use).
// Client Component because starting the OAuth redirect needs
// window.location.origin, which isn't available on the server.
//
// Styled from screen 1a of design-con-bo.html: the mascot sits above the
// card with a speech bubble overlapping it, and a soft radial wash lifts the
// middle of the page out of the paper texture so the card has somewhere to
// sit.
//
// This is the only page that paints .paper-field. The cream and grain used
// to sit on <body> and so appeared behind every screen; it is kept here,
// where the page is nearly empty and the texture is what makes the card read
// as paper, and dropped everywhere else, where it was faint pattern behind
// text people are reading for an hour.
"use client";

import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import { btnPrimary, display, shadowLg } from "@/components/ui/kit";

export default function LoginPage() {
  async function signInWithGoogle() {
    const supabase = createClient();
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
  }

  return (
    <main className="relative flex flex-1 items-center justify-center p-6">
      {/* The cream-and-grain field, painted only on this page. */}
      <div aria-hidden className="paper-field" />

      {/* Fades the page texture out behind the card, so the outline reads
          cleanly against it. Decorative only, hence aria-hidden. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(255,251,244,.97)_30%,rgba(255,251,244,.55)_62%,rgba(255,251,244,.1)_100%)]"
      />

      <div className="relative flex w-full max-w-[520px] flex-col items-center">
        <div
          className={`relative z-20 h-[132px] w-[132px] overflow-hidden rounded-full border-[3px] border-ink bg-surface-sunken ${shadowLg} [animation:cowBob_3.6s_ease-in-out_infinite]`}
        >
          <Image
            src="/cow-mascot.png"
            alt=""
            width={132}
            height={132}
            priority
            className="h-full w-full object-cover"
          />
        </div>

        {/* Overlaps the mascot's lower right, as in the design. Decorative,
            so it is hidden from screen readers rather than read out between
            the mascot and the heading. */}
        <div
          aria-hidden
          className="relative z-30 -mt-4 ml-[150px] self-center rounded-[14px] border-2 border-ink bg-yellow px-3 py-2 text-xs font-bold text-ink shadow-[3px_3px_0_var(--ink)] [animation:bubbleFloat_3.6s_ease-in-out_infinite]"
        >
          Học chăm nha!
        </div>

        <div
          className={`mt-5 flex w-full flex-col items-center gap-2 rounded-[22px] border-2 border-ink bg-surface px-8 py-9 text-center ${shadowLg}`}
        >
          <h1 className={`${display} text-[38px] leading-[1.15] text-balance`}>
            Thế Giới Của Loài Bò
          </h1>
          <p className="text-[15px] leading-relaxed text-ink-soft">
            Sign in to reach your question banks.
          </p>
          <button onClick={signInWithGoogle} className={`${btnPrimary} mt-5 px-8 py-3.5 text-base`}>
            <span className="grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-ink bg-surface text-[12px] font-extrabold">
              G
            </span>
            Sign in with Google
          </button>
        </div>
      </div>
    </main>
  );
}
