// ---- Path: apps/web/src/lib/progress-sync.ts ----
// PERSIST_PROGRESS → sessionStorage (instant) + lessons.progress_* via the column-grant-limited UPDATE (§3.4), debounced.
import { UuidSchema, type PlaybackPointer } from "@tutor/shared";
import { getSupabase } from "./auth-token";
import { saveResume } from "./session-resume";

export type ProgressSync = { save(pointer: PlaybackPointer): void; flush(): void };

export function createProgressSync(lessonId: string): ProgressSync {
  const persistRemote = UuidSchema.safeParse(lessonId).success;
  let pending: PlaybackPointer | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = () => {
    timer = null;
    const p = pending;
    pending = null;
    if (!p || !persistRemote) return;
    const q = getSupabase()
      .from("lessons")
      .update({ progress_slide: p.slide_index, progress_step: p.step_index })
      .eq("id", lessonId);
    // PostgREST builders only execute when awaited/then-ed.
    void Promise.resolve(q).catch(() => undefined);
  };

  return {
    save(pointer) {
      saveResume(lessonId, pointer);
      pending = pointer;
      timer ??= setTimeout(write, 500);
    },
    flush() {
      if (timer) clearTimeout(timer);
      write();
    },
  };
}
