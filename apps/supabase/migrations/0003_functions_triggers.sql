-- ---- Path: /supabase/migrations/0003_functions_triggers.sql ----

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists lessons_set_updated_at on public.lessons;
create trigger lessons_set_updated_at before update on public.lessons
for each row execute function public.set_updated_at();

-- Profile row for every auth user (anonymous guests included).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Clients may set lessons.notebook_id (column grant) -> ensure the notebook belongs to the same owner.
create or replace function public.enforce_lesson_notebook_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.notebook_id is not null and
     not exists (select 1 from public.notebooks n where n.id = new.notebook_id and n.owner_id = new.owner_id) then
    raise exception 'notebook_not_owned' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists lessons_notebook_owner_chk on public.lessons;
create trigger lessons_notebook_owner_chk before insert or update of notebook_id on public.lessons
for each row execute function public.enforce_lesson_notebook_owner();

-- RAG retrieval (vector). SECURITY INVOKER: called with the USER-scoped client so RLS applies (defense in depth).
create or replace function public.match_lesson_chunks(
  p_lesson_id       uuid,
  p_query_embedding extensions.vector(768),
  p_match_count     int   default 6,
  p_min_similarity  float default 0.35
)
returns table (id uuid, page int, chunk_index int, content text, similarity float)
language sql stable security invoker set search_path = public, extensions as $$
  select c.id, c.page, c.chunk_index, c.content,
         (1 - (c.embedding <=> p_query_embedding))::float as similarity
  from public.lesson_chunks c
  where c.lesson_id = coalesce((select l.source_lesson_id from public.lessons l where l.id = p_lesson_id), p_lesson_id)
    and c.embedding is not null
    and (1 - (c.embedding <=> p_query_embedding)) >= p_min_similarity
  order by c.embedding <=> p_query_embedding
  limit least(p_match_count, 12);
$$;

-- RAG fallback #1 (embeddings unavailable): keyword search. 'simple' config works for Bangla and English.
create or replace function public.search_lesson_chunks_keyword(
  p_lesson_id   uuid,
  p_query       text,
  p_match_count int default 6
)
returns table (id uuid, page int, chunk_index int, content text, score float)
language sql stable security invoker set search_path = public as $$
  select c.id, c.page, c.chunk_index, c.content,
         ts_rank(c.fts, websearch_to_tsquery('simple', p_query))::float as score
  from public.lesson_chunks c
  where c.lesson_id = coalesce((select l.source_lesson_id from public.lessons l where l.id = p_lesson_id), p_lesson_id)
    and c.fts @@ websearch_to_tsquery('simple', p_query)
  order by score desc, c.page, c.chunk_index
  limit least(p_match_count, 12);
$$;

-- RAG fallback #2 (nothing matches / no query): document order.
create or replace function public.lesson_chunks_in_page_order(
  p_lesson_id uuid,
  p_limit     int default 6
)
returns table (id uuid, page int, chunk_index int, content text)
language sql stable security invoker set search_path = public as $$
  select c.id, c.page, c.chunk_index, c.content
  from public.lesson_chunks c
  where c.lesson_id = coalesce((select l.source_lesson_id from public.lessons l where l.id = p_lesson_id), p_lesson_id)
  order by c.page, c.chunk_index
  limit least(p_limit, 12);
$$;

-- Atomic upsert-and-return; API compares result with DAILY_QUOTAS.
create or replace function public.bump_usage(
  p_owner uuid, p_lessons int default 0, p_qa int default 0,
  p_ocr_pages int default 0, p_tts_chars int default 0, p_stt_seconds int default 0
) returns public.usage_counters
language sql security definer set search_path = public as $$
  insert into public.usage_counters as u (owner_id, day, lessons, qa, ocr_pages, tts_chars, stt_seconds)
  values (p_owner, (now() at time zone 'utc')::date, p_lessons, p_qa, p_ocr_pages, p_tts_chars, p_stt_seconds)
  on conflict (owner_id, day) do update set
    lessons     = u.lessons     + excluded.lessons,
    qa          = u.qa          + excluded.qa,
    ocr_pages   = u.ocr_pages   + excluded.ocr_pages,
    tts_chars   = u.tts_chars   + excluded.tts_chars,
    stt_seconds = u.stt_seconds + excluded.stt_seconds
  returning u.*;
$$;

-- DEFERRED past v1 (after 2026-12-26): migrate_guest_data(), guest_migrations, stale_guest_users() and the purge job.
-- Sign-up upgrades the anonymous user IN PLACE (same uid), so v1 needs no migration.
