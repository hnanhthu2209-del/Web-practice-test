// Supabase client for use in the BROWSER (Client Components, event handlers).
// Every page that reads/writes a user's own library (subjects/banks/questions)
// goes through this — it carries the signed-in user's session so Postgres RLS
// policies (see supabase/migrations) can tell "owner" from "everyone else".
// Do not use this in Server Components/Route Handlers — use server.ts there.
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}
