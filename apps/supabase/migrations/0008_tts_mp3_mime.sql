-- ---- Path: /supabase/migrations/0008_tts_mp3_mime.sql ----
-- Allow both WAV and MP3 cached TTS clips under tts-cache/ in lesson-pdfs bucket.
update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/png', 'audio/wav', 'audio/mpeg']
where id = 'lesson-pdfs';
