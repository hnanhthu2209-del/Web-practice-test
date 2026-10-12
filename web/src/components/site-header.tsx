// Top bar shown on every signed-in page: app name + who's logged in + sign
// out. Server Component so it can read the session directly — no client-side
// fetch/flash of an empty header before the user loads.
//
// Styled from the header in design-con-bo.html: white bar, 2px ink rule
// underneath, the cow mark beside the app name, and the signed-in user's
// Google avatar on the right.
import Image from "next/image";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { CowLogo } from "@/components/cow-logo";
import { btnGhost, display } from "@/components/ui/kit";

export async function SiteHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const displayName =
    (user.user_metadata?.full_name as string | undefined) ?? user.email ?? "";
  // Google supplies a picture for most accounts, but not all — the initial
  // stands in so the header never has a hole where the avatar should be.
  const avatarUrl = user.user_metadata?.avatar_url as string | undefined;

  return (
    <header className="flex h-[68px] items-center justify-between border-b-2 border-ink bg-surface px-4 sm:px-7">
      <Link href="/" className="flex items-center gap-2.5">
        <CowLogo size={38} />
        <span className={`${display} text-xl font-bold`}>Thế Giới Của Loài Bò</span>
      </Link>

      <div className="flex items-center gap-3">
        <span className="hidden h-9 w-9 overflow-hidden rounded-full border-2 border-ink bg-surface-sunken sm:block">
          {avatarUrl ? (
            <Image
              src={avatarUrl}
              alt=""
              width={36}
              height={36}
              // Google serves these from a domain we haven't configured for
              // next/image's optimiser, and an avatar is already tiny — so
              // it's passed through untouched rather than proxied.
              unoptimized
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="grid h-full w-full place-items-center text-sm font-bold">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
          )}
        </span>
        <span className="hidden text-sm font-semibold sm:block">{displayName}</span>
        <form action="/auth/signout" method="post">
          <button type="submit" className={`${btnGhost} px-3.5 py-1.5 text-xs`}>
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
