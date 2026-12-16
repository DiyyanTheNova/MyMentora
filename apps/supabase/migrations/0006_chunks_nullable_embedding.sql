-- ---- Path: /supabase/migrations/0006_chunks_nullable_embedding.sql ----
-- A4: allow chunks stored without an embedding (embedding provider down) so keyword/page-order RAG still works.
alter table public.lesson_chunks alter column embedding drop not null;
