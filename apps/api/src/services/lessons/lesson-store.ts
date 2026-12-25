// ---- Path: /apps/api/src/services/lessons/lesson-store.ts ----
import type { FastifyInstance } from "fastify";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Language,
  LessonDetailResponse,
  Mode,
  PublicLessonProtocol,
  TeacherNotes,
} from "@tutor/shared";
import { sha256Hex } from "../../lib/hash";

export interface LessonRow {
  id: string;
  owner_id: string;
  notebook_id: string | null;
  source_lesson_id: string | null;
  mode: Mode;
  language: Language;
  status: "queued" | "ingesting" | "planning" | "streaming" | "ready" | "failed";
  title: string;
  source_kind: "pdf" | "prompt";
  user_prompt: string | null;
  illustrations: boolean;
  pdf_storage_path: string | null;
  pdf_sha256: string | null;
  pdf_page_count: number | null;
  protocol: PublicLessonProtocol | null;
  progress_slide: number;
  progress_step: number;
  error_code: string | null;
  model_trace: Record<string, unknown>;
  kept_at: string | null;
  created_at: string;
}

export interface ChunkRow {
  page: number;
  chunk_index: number;
  content: string;
  token_count: number;
}

export function computePlannerFingerprint(args: {
  sourceKind: "pdf" | "prompt";
  mode: Mode;
  language: Language;
  pdfSha256: string | null;
  userPrompt: string | null;
}): string {
  const normalizedPrompt = (args.userPrompt ?? "").trim().replace(/\s+/g, " ");
  const filePart = args.pdfSha256 ?? "";
  return sha256Hex(`${args.sourceKind}|${args.mode}|${args.language}|${filePart}|${normalizedPrompt}`);
}

export class LessonStore {
  private readonly devLessons = new Map<string, LessonRow>();

  constructor(
    private readonly app: FastifyInstance,
    private readonly devFallbackEnabled = false,
  ) {}

  saveDevFixtureLesson(args: {
    id: string;
    owner_id: string;
    mode: Mode;
    language: Language;
    user_prompt?: string | null;
    protocol: PublicLessonProtocol;
  }): LessonRow {
    if (this.devLessons.size >= 50) {
      const oldest = this.devLessons.keys().next().value;
      if (oldest) this.devLessons.delete(oldest);
    }
    const row: LessonRow = {
      id: args.id,
      owner_id: args.owner_id,
      notebook_id: null,
      source_lesson_id: null,
      mode: args.mode,
      language: args.language,
      status: "ready",
      title: args.protocol.title,
      source_kind: "prompt",
      user_prompt: args.user_prompt ?? null,
      illustrations: false,
      pdf_storage_path: null,
      pdf_sha256: null,
      pdf_page_count: null,
      protocol: args.protocol,
      progress_slide: 0,
      progress_step: 0,
      error_code: null,
      model_trace: { fixture: true, dev_memory_fallback: true },
      kept_at: null,
      created_at: new Date().toISOString(),
    };
    this.devLessons.set(args.id, row);
    return row;
  }

  getAdminClient(): SupabaseClient {
    const decorated = this.app as unknown as {
      supabaseAdmin?: SupabaseClient;
      supabase?: { admin?: SupabaseClient } | SupabaseClient;
    };
    if (decorated.supabaseAdmin) return decorated.supabaseAdmin;
    if (decorated.supabase && "admin" in decorated.supabase && decorated.supabase.admin) {
      return decorated.supabase.admin;
    }
    if (decorated.supabase && "from" in decorated.supabase) {
      return decorated.supabase;
    }
    throw new Error("supabase_admin_unavailable");
  }

  getUserClient(jwt: string): SupabaseClient {
    const decorated = this.app as unknown as {
      userClient?: (token: string) => SupabaseClient;
      supabase?: {
        userClient?: (token: string) => SupabaseClient;
        forUser?: (token: string) => SupabaseClient;
      };
    };
    if (typeof decorated.userClient === "function") return decorated.userClient(jwt);
    if (decorated.supabase && typeof decorated.supabase.userClient === "function") {
      return decorated.supabase.userClient(jwt);
    }
    if (decorated.supabase && typeof decorated.supabase.forUser === "function") {
      return decorated.supabase.forUser(jwt);
    }
    return this.getAdminClient();
  }

  async uploadPdf(storagePath: string, bytes: Buffer): Promise<void> {
    const admin = this.getAdminClient();
    const { error } = await admin.storage.from("lesson-pdfs").upload(storagePath, bytes, {
      contentType: "application/pdf",
      upsert: true,
    });
    if (error) {
      throw new Error(`storage_upload_failed: ${error.message}`);
    }
  }

  async uploadPng(storagePath: string, bytes: Buffer): Promise<void> {
    const admin = this.getAdminClient();
    const { error } = await admin.storage.from("lesson-pdfs").upload(storagePath, bytes, {
      contentType: "image/png",
      upsert: true,
    });
    if (error) {
      throw new Error(`storage_upload_failed: ${error.message}`);
    }
  }

  async downloadPdf(storagePath: string): Promise<Buffer> {
    const admin = this.getAdminClient();
    const { data, error } = await admin.storage.from("lesson-pdfs").download(storagePath);
    if (error || !data) {
      throw new Error(`storage_download_failed: ${error?.message ?? "empty"}`);
    }
    const ab = await data.arrayBuffer();
    return Buffer.from(ab);
  }

  async createLesson(row: {
    id: string;
    owner_id: string;
    source_lesson_id?: string | null;
    mode: Mode;
    language: Language;
    status?: LessonRow["status"];
    title?: string;
    source_kind: "pdf" | "prompt";
    user_prompt?: string | null;
    illustrations: boolean;
    pdf_storage_path?: string | null;
    pdf_sha256?: string | null;
    pdf_page_count?: number | null;
    protocol?: PublicLessonProtocol | null;
    model_trace?: Record<string, unknown>;
  }): Promise<LessonRow> {
    const admin = this.getAdminClient();
    const { data, error } = await admin
      .from("lessons")
      .insert({
        id: row.id,
        owner_id: row.owner_id,
        source_lesson_id: row.source_lesson_id ?? null,
        mode: row.mode,
        language: row.language,
        status: row.status ?? "queued",
        title: row.title ?? "",
        source_kind: row.source_kind,
        user_prompt: row.user_prompt ?? null,
        illustrations: row.illustrations,
        pdf_storage_path: row.pdf_storage_path ?? null,
        pdf_sha256: row.pdf_sha256 ?? null,
        pdf_page_count: row.pdf_page_count ?? null,
        protocol: row.protocol ?? null,
        model_trace: row.model_trace ?? {},
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`lesson_insert_failed: ${error?.message ?? "no_data"}`);
    }
    return data as LessonRow;
  }

  /** S-21: Reads use user-scoped client (RLS) + explicit owner filter so cross-user access returns null -> 404. */
  async getLessonForOwner(lessonId: string, ownerId: string, jwt: string): Promise<LessonRow | null> {
    if (this.devFallbackEnabled) {
      const devRow = this.devLessons.get(lessonId);
      if (devRow) {
        return devRow.owner_id === ownerId ? devRow : null;
      }
    }
    const client = jwt ? this.getUserClient(jwt) : this.getAdminClient();
    const { data, error } = await client
      .from("lessons")
      .select("*")
      .eq("id", lessonId)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (error || !data) return null;
    return data as LessonRow;
  }

  /** §4.3: Atomic claim `queued -> ingesting` so concurrent stream opens never duplicate work. */
  async claimQueuedLesson(lessonId: string, ownerId: string): Promise<LessonRow | null> {
    const admin = this.getAdminClient();
    const { data, error } = await admin
      .from("lessons")
      .update({ status: "ingesting" })
      .eq("id", lessonId)
      .eq("owner_id", ownerId)
      .eq("status", "queued")
      .select("*")
      .maybeSingle();

    if (error || !data) return null;
    return data as LessonRow;
  }

  async hasActiveGenerationForOwner(ownerId: string, excludeLessonId: string): Promise<boolean> {
    const admin = this.getAdminClient();
    try {
      const staleCutoff = new Date(Date.now() - 2 * 60_000).toISOString();
      // Expire abandoned in-flight rows older than 2 minutes so a server restart never locks out the owner.
      await admin
        .from("lessons")
        .update({ status: "failed" })
        .eq("owner_id", ownerId)
        .in("status", ["ingesting", "planning", "streaming"])
        .lt("updated_at", staleCutoff);
    } catch {
      /* non-fatal (e.g. minimal test mocks) */
    }

    const { count, error } = await admin
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .neq("id", excludeLessonId)
      .in("status", ["ingesting", "planning", "streaming"]);

    if (error) {
      this.app.log.error(
        { err: { code: error.code, message: error.message }, ownerId },
        "lessons.active_generation_check_failed",
      );
      return false;
    }

    return (count ?? 0) > 0;
  }

  async updateStatus(
    lessonId: string,
    status: LessonRow["status"],
    extra: Partial<Pick<LessonRow, "title" | "pdf_page_count" | "error_code" | "model_trace">> = {},
  ): Promise<void> {
    const admin = this.getAdminClient();
    await admin.from("lessons").update({ status, ...extra }).eq("id", lessonId);
  }

  /** Re-queues a failed or orphaned in-flight lesson owned by `ownerId` so streaming can resume. */
  async requeueLessonForOwner(lessonId: string, ownerId: string, jwt: string): Promise<LessonRow | null> {
    const existing = await this.getLessonForOwner(lessonId, ownerId, jwt);
    if (!existing || existing.status === "ready") return existing;
    const admin = this.getAdminClient();
    const { data, error } = await admin
      .from("lessons")
      .update({ status: "queued", error_code: null })
      .eq("id", lessonId)
      .eq("owner_id", ownerId)
      .select("*")
      .maybeSingle();
    if (error || !data) return existing;
    return data as LessonRow;
  }

  /** D7 / S-15: TeacherNotes persisted ONLY in server-only `lesson_private`. */
  async saveTeacherNotes(args: {
    lessonId: string;
    ownerId: string;
    notes: TeacherNotes;
    fingerprint: string;
  }): Promise<void> {
    const admin = this.getAdminClient();
    const { error } = await admin.from("lesson_private").upsert(
      {
        lesson_id: args.lessonId,
        owner_id: args.ownerId,
        teacher_notes: args.notes,
        planner_fingerprint: args.fingerprint,
      },
      { onConflict: "lesson_id" },
    );
    if (error) {
      throw new Error(`lesson_private_upsert_failed: ${error.message}`);
    }
  }

  async getTeacherNotes(lessonId: string): Promise<TeacherNotes | null> {
    const admin = this.getAdminClient();
    const { data, error } = await admin
      .from("lesson_private")
      .select("teacher_notes")
      .eq("lesson_id", lessonId)
      .maybeSingle();

    if (error || !data) return null;
    return (data as { teacher_notes: TeacherNotes }).teacher_notes;
  }

  /** §4.2 Cost Lever 1: Reuse verified TeacherNotes for same owner + fingerprint. */
  async findReusableNotes(ownerId: string, fingerprint: string): Promise<TeacherNotes | null> {
    const admin = this.getAdminClient();
    const { data, error } = await admin
      .from("lesson_private")
      .select("teacher_notes")
      .eq("owner_id", ownerId)
      .eq("planner_fingerprint", fingerprint)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    return (data as { teacher_notes: TeacherNotes }).teacher_notes;
  }

  async getLessonChunks(rootLessonId: string, pages?: number[]): Promise<ChunkRow[]> {
    const admin = this.getAdminClient();
    let query = admin
      .from("lesson_chunks")
      .select("page, chunk_index, content, token_count")
      .eq("lesson_id", rootLessonId)
      .order("page", { ascending: true })
      .order("chunk_index", { ascending: true });

    if (pages && pages.length > 0) {
      query = query.in("page", pages);
    }

    const { data, error } = await query;
    if (error || !data) return [];
    return data as ChunkRow[];
  }

  /** §4.3 step 6: Flushes PublicLessonProtocol (never teacher_notes) incrementally per slide. */
  async flushProtocol(lessonId: string, protocol: PublicLessonProtocol): Promise<void> {
    if (this.devFallbackEnabled) {
      const dev = this.devLessons.get(lessonId);
      if (dev) {
        this.devLessons.set(lessonId, { ...dev, title: protocol.title, protocol });
      }
    }
    const admin = this.getAdminClient();
    await admin.from("lessons").update({ title: protocol.title, protocol }).eq("id", lessonId);
  }

  async markLessonReady(
    lessonId: string,
    protocol: PublicLessonProtocol,
    modelTrace: Record<string, unknown>,
  ): Promise<void> {
    const admin = this.getAdminClient();
    const { error } = await admin
      .from("lessons")
      .update({
        status: "ready",
        title: protocol.title,
        protocol,
        error_code: null,
        model_trace: modelTrace,
      })
      .eq("id", lessonId);

    if (error) {
      throw new Error(`lesson_ready_update_failed: ${error.message}`);
    }
  }

  async markLessonFailed(lessonId: string, errorCode: string): Promise<void> {
    const admin = this.getAdminClient();
    await admin
      .from("lessons")
      .update({ status: "failed", error_code: errorCode })
      .eq("id", lessonId);
  }

  /** D23 / S-29: Deletes lesson rows (variants cascade) + `{lesson_id}/` storage prefixes. */
  async deleteLessonForOwner(lessonId: string, ownerId: string, jwt: string): Promise<boolean> {
    const existing = await this.getLessonForOwner(lessonId, ownerId, jwt);
    if (!existing) return false;

    const admin = this.getAdminClient();
    const { data: variants } = await admin
      .from("lessons")
      .select("id")
      .eq("source_lesson_id", lessonId);

    const idsToClean = [
      lessonId,
      ...((variants as Array<{ id: string }> | null) ?? []).map((v) => v.id),
    ];

    for (const prefixId of idsToClean) {
      const { data: objects } = await admin.storage
        .from("lesson-pdfs")
        .list(prefixId, { limit: 100 });
      if (objects && objects.length > 0) {
        const paths: string[] = [];
        for (const obj of objects) {
          if (obj.id) {
            paths.push(`${prefixId}/${obj.name}`);
          } else {
            const { data: nested } = await admin.storage
              .from("lesson-pdfs")
              .list(`${prefixId}/${obj.name}`, { limit: 200 });
            for (const sub of nested ?? []) {
              if (sub.name) paths.push(`${prefixId}/${obj.name}/${sub.name}`);
            }
          }
        }
        if (paths.length > 0) {
          await admin.storage.from("lesson-pdfs").remove(paths);
        }
      }
    }

    const { error } = await admin
      .from("lessons")
      .delete()
      .eq("id", lessonId)
      .eq("owner_id", ownerId);

    if (error) {
      throw new Error(`lesson_delete_failed: ${error.message}`);
    }
    return true;
  }

  toDetailResponse(row: LessonRow): LessonDetailResponse {
    const trace = row.model_trace ?? {};
    return {
      id: row.id,
      status: row.status,
      mode: row.mode,
      language: row.language,
      title: row.title,
      illustrations: Boolean(row.illustrations),
      fixture: trace.fixture === true,
      source_lesson_id: row.source_lesson_id,
      notebook_id: row.notebook_id,
      kept_at: row.kept_at,
      created_at: row.created_at,
      progress: {
        slide_index: row.progress_slide,
        step_index: row.progress_step,
      },
      protocol: row.status === "ready" ? row.protocol : null,
    };
  }
}
