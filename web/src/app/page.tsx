// Home page = the library (PRD §4.2). Server Component: fetches the
// signed-in user's Term -> Subject -> Bank tree, then hands it to
// LibraryView for the interactive add/delete controls.
//
// The user's name is read here too, for the greeting card in the design —
// LibraryView is a Client Component and can't reach the session itself.
import { getLibrary } from "@/lib/data/library";
import { createClient } from "@/lib/supabase/server";
import { LibraryView } from "@/components/library/library-view";

export default async function Home() {
  const supabase = await createClient();
  const [terms, { data: { user } }] = await Promise.all([
    getLibrary(),
    supabase.auth.getUser(),
  ]);

  const fullName = (user?.user_metadata?.full_name as string | undefined) ?? "";
  // "Hoang Nguyen Anh Thu" -> "Anh Thu": Vietnamese names put the given name
  // last, so greeting someone by the first word would use their family name.
  const givenName = fullName.trim().split(/\s+/).slice(-2).join(" ");

  return <LibraryView terms={terms} greetingName={givenName} />;
}
