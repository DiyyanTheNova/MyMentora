// ---- Path: /packages/shared/src/constants.ts ----
export const SCHEMA_VERSION = "1.0" as const;

export const LIMITS = {
  PDF_MAX_BYTES: 20 * 1024 * 1024,
  STUDY_FILE_MAX_BYTES: 10 * 1024 * 1024,
  INGEST_CONCURRENCY: 1,
  PDF_MAX_PAGES_GUEST: 25,
  PDF_MAX_PAGES_USER: 60,
  OCR_MAX_PAGES_PER_LESSON: 20,
  MIN_TEXT_CHARS_PER_PAGE: 40, // below this the page is treated as scanned -> OCR
  CHUNK_TARGET_TOKENS: 400,
  CHUNK_OVERLAP_TOKENS: 50,
  EMBEDDING_DIMS: 768,
  MAX_SLIDES: 15,
  MAX_STEPS_PER_SLIDE: 10,
  MAX_ACTIONS_PER_STEP: 4,
  MAX_SLIDE_PAGES: 6,
  SPEECH_TEXT_MAX: 280,
  TTS_TEXT_MAX: 400,
  PROMPT_MAX: 2000,
  QA_TEXT_MAX: 800,
  QA_MAX_STEPS: 5,
  QA_PNG_MAX_BYTES: 4 * 1024 * 1024,
  QA_PNG_MIN_DIM: 200,
  QA_PNG_MAX_DIM: 2400,
  STT_AUDIO_MAX_BYTES: 5 * 1024 * 1024,
  STT_AUDIO_MIN_MS: 300,
  STT_AUDIO_MAX_MS: 30_000,
  MAX_HINT_LEVEL: 3,
  TTS_RATE_MIN: 0.8,
  TTS_RATE_MAX: 1.5,
  /** board_summary is capped at ~300 tokens; Bangla needs more chars/token, so the char cap is generous. */
  BOARD_SUMMARY_MAX_TOKENS: 300,
  BOARD_SUMMARY_MAX_CHARS: 1500,
  ILLUSTRATION_SUBJECT_MAX: 80,
  MAX_FRACTION_DENOMINATOR: 24,
} as const;

/** Browser speechSynthesis (tier 1) rate range exposed in the UI. */
export const SPEECH_RATE = { MIN: 0.8, MAX: 1.5, DEFAULT: 1 } as const;

export const DAILY_QUOTAS = {
  guest: { lessons: 3, qa: 30, ocr_pages: 20, tts_chars: 40_000, stt_seconds: 300 },
  user: { lessons: 20, qa: 200, ocr_pages: 120, tts_chars: 250_000, stt_seconds: 1_800 },
} as const;
