// ---- Path: apps/web/src/lib/session-resume.ts ----
// L-02: the ONLY sessionStorage user. Mirrors {lessonId, pointer} for refresh recovery (I-5, R-16).
import { PlaybackPointerSchema, UuidSchema } from "@tutor/shared";
import type { PlaybackPointer } from "@tutor/shared";
import { z } from "zod";

const KEY = "mymentora.resume.v1";
const ResumeSchema = z.object({ lessonId: UuidSchema, pointer: PlaybackPointerSchema });

export function saveResume(lessonId: string, pointer: PlaybackPointer): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ lessonId, pointer }));
  } catch {
    /* ignore */
  }
}

export function loadResume(lessonId: string): PlaybackPointer | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = ResumeSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.lessonId === lessonId ? parsed.data.pointer : null;
  } catch {
    return null;
  }
}
