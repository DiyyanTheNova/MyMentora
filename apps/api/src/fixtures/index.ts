// ---- Path: /apps/api/src/fixtures/index.ts ----
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  goldenFor,
  PublicLessonProtocolSchema,
  SCHEMA_VERSION,
  TeacherNotesSchema,
  type Language,
  type Mode,
  type PublicLessonProtocol,
  type TeacherNotes,
} from "@tutor/shared";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const NOTES_DIR = existsSync(join(CURRENT_DIR, "notes"))
  ? join(CURRENT_DIR, "notes")
  : resolve(CURRENT_DIR, "../src/fixtures/notes");

const notesCache = new Map<Mode, TeacherNotes>();

export function getGoldenTeacherNotes(mode: Mode): TeacherNotes {
  const cached = notesCache.get(mode);
  if (cached) return cached;

  const raw = readFileSync(join(NOTES_DIR, `${mode}.json`), "utf8");
  const parsed = TeacherNotesSchema.parse(JSON.parse(raw));
  notesCache.set(mode, parsed);
  return parsed;
}

export function getGoldenLessonProtocol(args: {
  lessonId: string;
  mode: Mode;
  language: Language;
}): PublicLessonProtocol {
  const base = goldenFor(args.mode);
  return PublicLessonProtocolSchema.parse({
    ...base,
    schema_version: SCHEMA_VERSION,
    lesson_id: args.lessonId,
    mode: args.mode,
    language: args.language,
  });
}

export function getGoldenLessonBundle(args: {
  lessonId: string;
  mode: Mode;
  language: Language;
}): { protocol: PublicLessonProtocol; notes: TeacherNotes } {
  return {
    protocol: getGoldenLessonProtocol(args),
    notes: getGoldenTeacherNotes(args.mode),
  };
}
