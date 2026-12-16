// ---- Path: /apps/api/src/services/lessons/access.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LanguageSchema, ModeSchema, type Language, type Mode } from "@tutor/shared";

/* ───────── Supabase clients (the ONE adapter to plugins/supabase.ts) ───────── */

export interface SupabaseClients {
  /** Service-role client: lesson_private, bump_usage, qa_logs writes. */
  admin: SupabaseClient;
  /** User-scoped client factory — RLS applies (S-21). */
  user: (jwt: string) => SupabaseClient;
}

interface ClientSource {
  supabaseAdmin?: SupabaseClient;
  userClient?: (jwt: string) => SupabaseClient;
  supabase?: {
    admin?: SupabaseClient | (() => SupabaseClient);
    userClient?: (jwt: string) => SupabaseClient;
    user?: (jwt: string) => SupabaseClient;
  };
}

/** Adapter to plugins/supabase.ts (`app.supabaseAdmin` + `app.userClient(jwt)`). */
export function resolveClients(app: FastifyInstance): SupabaseClients {
  const src = app as unknown as ClientSource;
  if (src.supabaseAdmin && typeof src.userClient === "function") {
    const make = src.userClient;
    return { admin: src.supabaseAdmin, user: (jwt: string) => make(jwt) };
  }
  const nested = src.supabase;
  if (nested) {
    const admin = typeof nested.admin === "function" ? nested.admin() : nested.admin;
    const make = nested.userClient ?? nested.user;
    if (admin && make) return { admin, user: (jwt: string) => make.call(nested, jwt) };
  }
  throw new Error("supabase plugin is not registered");
}

/* ───────── Loose protocol view (partial lessons are valid while streaming) ───────── */

const LooseActionSchema = z.object({ id: z.string(), type: z.string() }).passthrough();
const LooseStepSchema = z
  .object({
    id: z.string(),
    speech_text: z.string(),
    tts_text: z.string().optional(),
    canvas_actions: z.array(LooseActionSchema).default([]),
  })
  .passthrough();
const LooseSlideSchema = z
  .object({
    id: z.string(),
    title: z.string().default(""),
    source_pages: z.array(z.number().int()).default([]),
    steps: z.array(LooseStepSchema).default([]),
  })
  .passthrough();
export const LooseProtocolSchema = z.object({ slides: z.array(LooseSlideSchema) }).passthrough();
export type LooseProtocol = z.infer<typeof LooseProtocolSchema>;

export function parseLooseProtocol(raw: unknown): LooseProtocol | null {
  const res = LooseProtocolSchema.safeParse(raw);
  return res.success ? res.data : null;
}

/* ───────── Ownership ───────── */

export interface LessonRow {
  id: string;
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  sourceLessonId: string | null;
  protocol: LooseProtocol | null;
}

/**
 * Reads through the USER client, so RLS hides other people's lessons.
 * Returns null for "missing" and "not yours" alike → the route answers 404, never 403 (S-07/S-21).
 */
export async function loadOwnedLesson(user: SupabaseClient, lessonId: string): Promise<LessonRow | null> {
  const { data, error } = await user
    .from("lessons")
    .select("id, mode, language, source_kind, source_lesson_id, protocol")
    .eq("id", lessonId)
    .maybeSingle();
  if (error) throw new Error("lesson_lookup_failed");
  if (!data) return null;
  const mode = ModeSchema.safeParse(data.mode);
  const language = LanguageSchema.safeParse(data.language);
  if (!mode.success || !language.success) throw new Error("lesson_row_invalid");
  return {
    id: String(data.id),
    mode: mode.data,
    language: language.data,
    sourceKind: data.source_kind === "pdf" ? "pdf" : "prompt",
    sourceLessonId: typeof data.source_lesson_id === "string" ? data.source_lesson_id : null,
    protocol: parseLooseProtocol(data.protocol),
  };
}
