// Import screen (PRD §4.3). Server Component: fetches the subject/term
// picker data and an optional preselected subject from ?subject=<id> (set
// by the "+ Import bank" link on a library subject card), then hands off
// to ImportView for the file-upload/preview/confirm interactivity.
import { getSubjectsAndTerms } from "@/lib/data/library";
import { ImportView } from "@/components/import/import-view";

export default async function ImportPage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string }>;
}) {
  const { subject } = await searchParams;
  const { subjects, terms } = await getSubjectsAndTerms();

  return (
    <ImportView subjects={subjects} terms={terms} preselectedSubjectId={subject} />
  );
}
