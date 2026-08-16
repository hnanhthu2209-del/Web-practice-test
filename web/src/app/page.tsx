// Home page = the library (PRD §4.2). Server Component: fetches the
// signed-in user's Term -> Subject -> Bank tree, then hands it to
// LibraryView for the interactive add/delete controls.
import { getLibrary } from "@/lib/data/library";
import { LibraryView } from "@/components/library/library-view";

export default async function Home() {
  const terms = await getLibrary();
  return <LibraryView terms={terms} />;
}
