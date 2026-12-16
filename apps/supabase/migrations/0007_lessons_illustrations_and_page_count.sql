-- ---- Path: /supabase/migrations/0007_lessons_illustrations_and_page_count.sql ----
-- Add opt-in illustrations flag on lessons and allow queued PDF rows before worker ingest populates pdf_page_count.
alter table public.lessons add column if not exists illustrations boolean not null default false;
alter table public.lessons drop constraint if exists lessons_pdf_requires_path;
alter table public.lessons add constraint lessons_pdf_requires_path
  check (source_kind <> 'pdf' or pdf_storage_path is not null);
