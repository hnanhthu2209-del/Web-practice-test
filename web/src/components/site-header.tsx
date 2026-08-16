// Top bar shown on every signed-in page: app name + who's logged in + sign
// out. Server Component so it can read the session directly — no client-side
// fetch/flash of an empty header before the user loads.
import { createClient } from "@/lib/supabase/server";

export async function SiteHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const displayName =
    (user.user_metadata?.full_name as string | undefined) ?? user.email;

  return (
    <header className="flex items-center justify-between border-b border-zinc-200 px-6 py-3">
      <span className="font-semibold">Thế Giới Của Loài Bò</span>
      <div className="flex items-center gap-3 text-sm text-zinc-600">
        <span>{displayName}</span>
        <form action="/auth/signout" method="post">
          <button type="submit" className="underline hover:text-black">
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
