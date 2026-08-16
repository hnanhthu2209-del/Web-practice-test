-- Storage bucket for raw uploaded bank source files (PRD §4.3 step 1 /
-- §5 Auditability: "raw source files are never discarded after import").
-- Objects are stored at "<owner_id>/<bank_id>/<original filename>" — the
-- policies below use that first path segment to scope access to the owner,
-- the same pattern the table RLS in the previous migration uses.
insert into storage.buckets (id, name, public)
values ('bank-sources', 'bank-sources', false)
on conflict (id) do nothing;

create policy "bank_sources_owner_select"
  on storage.objects for select
  using (bucket_id = 'bank-sources' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "bank_sources_owner_insert"
  on storage.objects for insert
  with check (bucket_id = 'bank-sources' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "bank_sources_owner_delete"
  on storage.objects for delete
  using (bucket_id = 'bank-sources' and (storage.foldername(name))[1] = auth.uid()::text);
