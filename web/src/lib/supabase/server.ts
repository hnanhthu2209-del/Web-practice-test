// Supabase client for use on the SERVER (Server Components, Route Handlers,
// Server Actions). Reads the session from the incoming request's cookies so
// RLS-protected queries (e.g. loading a user's subjects/banks on first paint)
// run as that user, not anonymously. Needed alongside client.ts because
// Next.js's App Router splits rendering between server and browser — each
// side needs its own Supabase client wired to its own cookie access pattern.
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component that can't set cookies — safe to
            // ignore as long as middleware.ts is refreshing the session.
          }
        },
      },
    },
  );
}
