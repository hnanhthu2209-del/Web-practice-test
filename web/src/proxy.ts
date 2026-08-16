// Next.js entry point that runs updateSession() on (almost) every request.
// This is what makes Google-login sessions (PRD §4.1) persist across the
// whole app instead of just the page that first set the cookie.
// Named "proxy" (not "middleware") per Next.js 16's renamed file convention.
import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except static assets and image optimization,
     * so we don't waste a Supabase call refreshing sessions for a .svg.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
