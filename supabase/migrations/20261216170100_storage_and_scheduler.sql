-- Private bucket for client documents. storage.objects has RLS enabled and gets no policy, so
-- anonymous and signed-in users can neither read, list nor write. Phase 2 hands out server-issued
-- signed upload and download URLs instead.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Scheduler building blocks. The job itself arrives with the job runner in Phase 2.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;
