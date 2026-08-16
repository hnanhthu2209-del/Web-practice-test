// Refreshes the Supabase auth session on every request. Server Components
// can't write cookies, so if we only relied on server.ts the session would
// silently expire while the user kept clicking around — this middleware
// (wired up in src/middleware.ts) is what keeps someone logged in across
// page loads without a full re-login. Supports the whole app, not one flow.
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Touches the session so expired tokens get refreshed before any page
  // or route handler runs. Do not remove — without this call, cookies
  // never actually get refreshed.
  await supabase.auth.getUser();

  return supabaseResponse;
}
