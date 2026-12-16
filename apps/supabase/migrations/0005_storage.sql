-- ---- Path: /supabase/migrations/0005_storage.sql ----
-- Private buckets. Folder = root lesson_id. Writes are service-role only (no insert/update/delete policies).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('lesson-pdfs',  'lesson-pdfs',  false, 20971520, array['application/pdf', 'image/png']),  -- {id}/source.pdf + {id}/pages/{n}.png
  ('qa-snapshots', 'qa-snapshots', false,  4194304, array['image/png'])
on conflict (id) do nothing;

drop policy if exists "owner reads own lesson files" on storage.objects;
create policy "owner reads own lesson files" on storage.objects for select to authenticated
using (
  bucket_id in ('lesson-pdfs', 'qa-snapshots')
  and exists (
    select 1 from public.lessons l
    where l.id::text = (storage.foldername(name))[1]
      and l.owner_id = (select auth.uid())
  )
);
