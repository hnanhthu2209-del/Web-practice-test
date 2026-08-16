// Entry point for "Take test" on a library subject card. Fetches the
// subject + its banks server-side, then hands off to TestFlow, which owns
// the whole setup -> live test -> results state machine client-side.
import { notFound } from "next/navigation";
import { getSubjectWithBanks } from "@/lib/data/library";
import { TestFlow } from "@/components/test/test-flow";

export default async function SetupPage({
  params,
}: {
  params: Promise<{ subjectId: string }>;
}) {
  const { subjectId } = await params;
  const found = await getSubjectWithBanks(subjectId);
  if (!found || found.banks.length === 0) notFound();

  return <TestFlow subject={found.subject} initialBanks={found.banks} />;
}
