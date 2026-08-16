// Server Actions for the library screens (add/delete term & subject, delete
// & rename bank). Grouped in one file per Next.js convention for files with
// a "use server" directive. Each mutation ends with revalidatePath("/") so
// the library page (a Server Component) re-fetches instead of going stale.
"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function addTerm(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from("terms").insert({ name: trimmed, owner_id: user.id });
  revalidatePath("/");
}

export async function deleteTerm(termId: string) {
  const supabase = await createClient();
  await supabase.from("terms").delete().eq("id", termId);
  revalidatePath("/");
}

export async function addSubject(termId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase
    .from("subjects")
    .insert({ term_id: termId, name: trimmed, owner_id: user.id });
  revalidatePath("/");
}

export async function deleteSubject(subjectId: string) {
  const supabase = await createClient();
  // banks/questions/options all cascade from subjects via FK — deleting the
  // subject row is enough to remove everything nested under it.
  await supabase.from("subjects").delete().eq("id", subjectId);
  revalidatePath("/");
}

export async function deleteBank(bankId: string) {
  const supabase = await createClient();
  await supabase.from("banks").delete().eq("id", bankId);
  revalidatePath("/");
}

export async function renameBank(bankId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  const supabase = await createClient();
  await supabase.from("banks").update({ name: trimmed }).eq("id", bankId);
  revalidatePath("/");
}
