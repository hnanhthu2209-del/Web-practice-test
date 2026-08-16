// Where Google sends the user back to after they approve sign-in. Supabase
// gives us a one-time `code` in the query string; exchanging it here is what
// actually creates the signed-in session (the login page only *starts* the
// OAuth redirect, it doesn't complete it). Part of the PRD §4.1 auth flow.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}/`);
    }
  }

  return NextResponse.redirect(`${origin}/login`);
}
