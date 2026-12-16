-- ---- Path: /supabase/migrations/0004_rls_grants.sql ----

alter table public.profiles       enable row level security;
alter table public.notebooks      enable row level security;
alter table public.lessons        enable row level security;
alter table public.lesson_private enable row level security;   -- no policies: service_role only
alter table public.lesson_chunks  enable row level security;
alter table public.qa_logs        enable row level security;
alter table public.usage_counters enable row level security;

-- Start from zero. (Supabase default privileges grant broad access; remove it, including for future objects.)
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, PUBLIC;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, PUBLIC;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- profiles
grant select on public.profiles to authenticated;
grant update (display_name, ui_language, preferred_lesson_language) on public.profiles to authenticated;
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- notebooks: permanent accounts only may create (guests blocked via the is_anonymous JWT claim)
grant select, insert, update, delete on public.notebooks to authenticated;
drop policy if exists notebooks_select_own on public.notebooks;
create policy notebooks_select_own on public.notebooks for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists notebooks_insert_own on public.notebooks;
create policy notebooks_insert_own on public.notebooks for insert to authenticated
  with check (owner_id = (select auth.uid()) and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') = 'false');
drop policy if exists notebooks_update_own on public.notebooks;
create policy notebooks_update_own on public.notebooks for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists notebooks_delete_own on public.notebooks;
create policy notebooks_delete_own on public.notebooks for delete to authenticated
  using (owner_id = (select auth.uid()));

-- lessons: clients read, delete, and update ONLY safe columns. INSERT is API-only (service role).
grant select, delete on public.lessons to authenticated;
grant update (notebook_id, title, progress_slide, progress_step, kept_at) on public.lessons to authenticated;
drop policy if exists lessons_select_own on public.lessons;
create policy lessons_select_own on public.lessons for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists lessons_update_own on public.lessons;
create policy lessons_update_own on public.lessons for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists lessons_delete_own on public.lessons;
create policy lessons_delete_own on public.lessons for delete to authenticated
  using (owner_id = (select auth.uid()));

-- lesson_private: intentionally NO grants and NO policies for anon/authenticated (D7).

-- chunks / qa_logs / usage: read-only for owners; all writes API-only
grant select on public.lesson_chunks, public.qa_logs, public.usage_counters to authenticated;
drop policy if exists chunks_select_own on public.lesson_chunks;
create policy chunks_select_own on public.lesson_chunks for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists qa_logs_select_own on public.qa_logs;
create policy qa_logs_select_own on public.qa_logs for select to authenticated
  using (owner_id = (select auth.uid()));
drop policy if exists usage_select_own on public.usage_counters;
create policy usage_select_own on public.usage_counters for select to authenticated
  using (owner_id = (select auth.uid()));

-- functions
grant execute on function public.match_lesson_chunks(uuid, extensions.vector, int, float) to authenticated, service_role;
grant execute on function public.search_lesson_chunks_keyword(uuid, text, int)            to authenticated, service_role;
grant execute on function public.lesson_chunks_in_page_order(uuid, int)                   to authenticated, service_role;
grant execute on function public.bump_usage(uuid, int, int, int, int, int)                to service_role;
