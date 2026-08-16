// The only page a signed-out visitor can reach (src/proxy.ts redirects
// everything else here per PRD §4.1: Google login is required for all use).
// Client Component because starting the OAuth redirect needs
// window.location.origin, which isn't available on the server.
"use client";

import { createClient } from "@/lib/supabase/client";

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
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-16 text-center">
      <div>
        <h1 className="text-2xl font-semibold">Thế Giới Của Loài Bò</h1>
        <p className="mt-1 text-zinc-600">Sign in to reach your question banks.</p>
      </div>
      <button
        onClick={signInWithGoogle}
        className="rounded-full bg-black px-6 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800"
      >
        Sign in with Google
      </button>
    </main>
  );
}
