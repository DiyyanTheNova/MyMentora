// ---- Path: /apps/api/src/services/lessons/qa-store.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { TeacherNotesSchema, type Language, type Step, type TeacherNotes } from "@tutor/shared";

export interface PendingQaRow {
  lesson_id: string;
  owner_id: string;
  request_id: string;
  slide_index: number;
  step_index: number;
  input_kind: "text" | "voice" | "circle";
  context: "raise_hand" | "socratic_reply";
  language: Language;
  question_text: string | null;
  transcript_confidence: number | null;
  snapshot_meta: unknown;
}

export interface ExistingQa {
  answerSteps: unknown;
  answerMeta: unknown;
  createdAt: string;
}

export interface FinalizePatch {
  answer_steps: unknown;
  answer_meta: unknown;
  retrieval: string;
  cited_pages: number[];
  model_trace: Record<string, unknown>;
  latency_ms: number;
}

export const SocraticStateSchema = z.record(
  z.object({ hint_level: z.number().int().min(0).max(3), resolved: z.boolean() }),
);
export type SocraticState = z.infer<typeof SocraticStateSchema>;

export interface PrivateLessonData {
  notes: TeacherNotes | null;
  socraticState: SocraticState;
}

const sampleQaStepsMap = new Map<string, readonly Step[]>();
const sampleSocraticMap = new Map<string, SocraticState>();

export function saveSampleQaSteps(ownerId: string, requestId: string, steps: readonly Step[]): void {
  const key = `${ownerId}:${requestId}`;
  if (sampleQaStepsMap.size >= 100) {
    const oldest = sampleQaStepsMap.keys().next().value;
    if (oldest) sampleQaStepsMap.delete(oldest);
  }
  sampleQaStepsMap.set(key, steps);
}

export function getSampleQaSteps(ownerId: string, requestId: string): readonly Step[] | null {
  return sampleQaStepsMap.get(`${ownerId}:${requestId}`) ?? null;
}

export function getSampleSocraticState(ownerId: string, mode: string): SocraticState {
  return sampleSocraticMap.get(`${ownerId}:${mode}`) ?? {};
}

export function saveSampleSocraticState(ownerId: string, mode: string, state: SocraticState): void {
  const key = `${ownerId}:${mode}`;
  if (sampleSocraticMap.size >= 100) {
    const oldest = sampleSocraticMap.keys().next().value;
    if (oldest) sampleSocraticMap.delete(oldest);
  }
  sampleSocraticMap.set(key, state);
}

/**
 * D7 / S-15: the ONLY module in the Q&A path that reads lesson_private (service role).
 * qa_logs: reads via the user client (RLS), writes via the admin client (clients have no write grants).
 */
export class QaStore {
  constructor(
    private readonly admin: SupabaseClient,
    private readonly user: SupabaseClient,
  ) {}

  async findExisting(ownerId: string, requestId: string): Promise<ExistingQa | null> {
    const { data, error } = await this.user
      .from("qa_logs")
      .select("answer_steps, answer_meta, created_at")
      .eq("owner_id", ownerId)
      .eq("request_id", requestId)
      .maybeSingle();
    if (error) throw new Error("qa_lookup_failed");
    if (!data) return null;
    return { answerSteps: data.answer_steps, answerMeta: data.answer_meta, createdAt: String(data.created_at) };
  }

  /** (owner_id, request_id) is unique → a racing double-submit returns "duplicate" (S-28 / R-10). */
  async insertPending(row: PendingQaRow): Promise<"inserted" | "duplicate"> {
    const { error } = await this.admin.from("qa_logs").insert(row);
    if (!error) return "inserted";
    if (error.code === "23505") return "duplicate";
    throw new Error("qa_log_insert_failed");
  }

  /** Called after EVERY step so /v1/tts can resolve qa step n while later steps are still streaming. */
  async saveSteps(ownerId: string, requestId: string, steps: unknown[]): Promise<void> {
    const { error } = await this.admin
      .from("qa_logs")
      .update({ answer_steps: steps })
      .eq("owner_id", ownerId)
      .eq("request_id", requestId);
    if (error) throw new Error("qa_log_update_failed");
  }

  async finalize(ownerId: string, requestId: string, patch: FinalizePatch): Promise<void> {
    const { error } = await this.admin
      .from("qa_logs")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("request_id", requestId);
    if (error) throw new Error("qa_log_update_failed");
  }

  async remove(ownerId: string, requestId: string): Promise<void> {
    await this.admin.from("qa_logs").delete().eq("owner_id", ownerId).eq("request_id", requestId);
  }

  async loadPrivate(lessonId: string, ownerId: string): Promise<PrivateLessonData> {
    const { data, error } = await this.admin
      .from("lesson_private")
      .select("teacher_notes, socratic_state")
      .eq("lesson_id", lessonId)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error) throw new Error("private_lookup_failed");
    if (!data) return { notes: null, socraticState: {} };
    const notes = TeacherNotesSchema.safeParse(data.teacher_notes);
    const state = SocraticStateSchema.safeParse(data.socratic_state);
    return { notes: notes.success ? notes.data : null, socraticState: state.success ? state.data : {} };
  }

  async saveSocraticState(lessonId: string, ownerId: string, state: SocraticState): Promise<void> {
    const { error } = await this.admin
      .from("lesson_private")
      .update({ socratic_state: state })
      .eq("lesson_id", lessonId)
      .eq("owner_id", ownerId);
    if (error) throw new Error("private_update_failed");
  }
}
