-- ---- Path: /supabase/migrations/0007_tts_cache_mime.sql ----
-- Allow cached Studio TTS audio/wav clips under tts-cache/{sha256}.wav in lesson-pdfs bucket.
update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/png', 'audio/wav']
where id = 'lesson-pdfs';
