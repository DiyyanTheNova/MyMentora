-- ---- Path: /supabase/migrations/0001_extensions_enums.sql ----
create extension if not exists vector with schema extensions;

do $$ begin
  create type public.lesson_mode as enum ('topic_explainer', 'socratic_helper', 'exam_prep');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lesson_language as enum ('bn', 'en', 'banglish');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lesson_status as enum ('queued', 'ingesting', 'planning', 'streaming', 'ready', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.notebook_shelf as enum ('revise_before_test', 'still_confusing', 'custom');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.qa_input_kind as enum ('text', 'voice', 'circle');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.chunk_source as enum ('text_layer', 'ocr');
exception when duplicate_object then null; end $$;
