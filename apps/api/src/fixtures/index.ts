// ---- Path: /apps/api/src/fixtures/index.ts ----
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  getDemoLesson,
  goldenFor,
  PublicLessonProtocolSchema,
  SCHEMA_VERSION,
  TeacherNotesSchema,
  UuidSchema,
  type DemoSlug,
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
  const resolvedLessonId = UuidSchema.safeParse(args.lessonId).success ? args.lessonId : base.lesson_id;
  return PublicLessonProtocolSchema.parse({
    ...base,
    schema_version: SCHEMA_VERSION,
    lesson_id: resolvedLessonId,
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

export function getDemoLessonBundle(args: {
  slug: DemoSlug;
  lessonId?: string;
}): { protocol: PublicLessonProtocol; notes: TeacherNotes } {
  const entry = getDemoLesson(args.slug);
  const resolvedLessonId =
    args.lessonId && UuidSchema.safeParse(args.lessonId).success
      ? args.lessonId
      : entry.protocol.lesson_id;
  const protocol = PublicLessonProtocolSchema.parse({
    ...entry.protocol,
    schema_version: SCHEMA_VERSION,
    lesson_id: resolvedLessonId,
  });
  const notes = TeacherNotesSchema.parse({
    core_objective: entry.summary.slice(0, 300),
    board_summary: `${entry.meta.title}: ${entry.summary}`.slice(0, 900),
    worked_solution: {
      steps: [
        {
          n: 1,
          explanation: entry.summary.slice(0, 400),
          result: entry.finalAnswer.slice(0, 120),
        },
      ],
      final_answer: entry.finalAnswer.slice(0, 300),
      verification: {
        method: "independent_resolve",
        passed: true,
        notes: "Verified built-in demo fixture.",
      },
    },
    likely_misconceptions: [],
    exam_traps: [],
    source_pages_used: [],
  });
  return { protocol, notes };
}
