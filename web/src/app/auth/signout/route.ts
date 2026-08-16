// POST-only sign-out endpoint. A plain link/GET would let a crawler or
// prefetch accidentally log the user out, so this only responds to a form
// POST from the header's sign-out button.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login", request.url));
}
