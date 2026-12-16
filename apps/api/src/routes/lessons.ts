// ---- Path: /apps/api/src/routes/lessons.ts ----
import { randomUUID } from "node:crypto";
import type { OutgoingHttpHeaders } from "node:http";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  ApiErrorSchema,
  CreateLessonFieldsSchema,
  CreateLessonResponseSchema,
  DAILY_QUOTAS,
  DeleteLessonResponseSchema,
  ExtendLessonRequestSchema,
  ExtendLessonResponseSchema,
  LessonDetailResponseSchema,
  LessonRefIdSchema,
  LIMITS,
  PublicLessonProtocolSchema,
  QaHistoryItemSchema,
  resolveSampleMode,
  SseEventSchema,
  StepSchema,
  UuidSchema,
  validateCreateLessonSource,
  type ErrorCode,
  type Mode,
  type QaHistoryItem,
  type Slide,
  type SseEvent,
} from "@tutor/shared";
import { isAppError } from "../lib/errors";
import type { Logger } from "../lib/logger";
import type { Env } from "../config/env";
import { getGoldenLessonBundle, getGoldenLessonProtocol } from "../fixtures";
import { runPass2ExtendSlides } from "../services/ai/pass2-stepper";
import { validatePdf } from "../services/ingest/pdf-validate";
import { replayGoldenFixture } from "../services/lessons/fixture-replay";

const LessonIdParamsSchema = z.object({
  lessonId: UuidSchema,
});

const LessonRefParamsSchema = z.object({
  lessonId: LessonRefIdSchema,
});

const MODE_FALLBACK_TITLE: Record<Mode, string> = {
  topic_explainer: "Topic walkthrough",
  socratic_helper: "Guided practice",
  exam_prep: "Exam prep session",
};

function deriveInitialTitle(prompt?: string, pdfFilename?: string, mode: Mode = "topic_explainer"): string {
  const cleanPrompt = (prompt ?? "").replace(/\s+/g, " ").trim();
  if (cleanPrompt.length > 0) return cleanPrompt.slice(0, 70);
  if (pdfFilename) {
    const base = pdfFilename
      .replace(/^.*[/\\]/, "")
      .replace(/\.pdf$/i, "")
      .replace(/[^\p{L}\p{N}\s._-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (base.length > 0) return base.slice(0, 70);
  }
  return MODE_FALLBACK_TITLE[mode];
}

function sendApiError(
  reply: FastifyReply,
  status: number,
  code: ErrorCode,
  message: string,
  retryable = false,
): FastifyReply {
  return reply.code(status).send({
    error: {
      code,
      message,
      message_key: `error.${code}`,
      request_id: reply.request.id,
      retryable,
    },
  });
}

export const lessonsRoutes: FastifyPluginAsync<{ env: Env }> = async (app, { env }) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const allowDevFixtureFallback = env.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK;
  /**
   * POST /v1/lessons (§2.7 & §2.9)
   * Accepts `application/json` or `multipart/form-data` (optional `pdf` + fields).
   */
  r.post(
    "/v1/lessons",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
      schema: {
        response: {
          201: CreateLessonResponseSchema,
          400: ApiErrorSchema,
          401: ApiErrorSchema,
          404: ApiErrorSchema,
          413: ApiErrorSchema,
          422: ApiErrorSchema,
          429: ApiErrorSchema,
          503: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }

      let rawFields: Record<string, unknown> = {};
      let pdfBuffer: Buffer | null = null;
      let pdfFilename: string | undefined;

      if (request.isMultipart()) {
        const parts = request.parts({
          limits: {
            fileSize: LIMITS.PDF_MAX_BYTES,
            files: 1,
            fields: 6,
            parts: 8,
          },
        });

        for await (const part of parts) {
          if (part.type === "file") {
            if (part.fieldname !== "pdf") {
              await part.toBuffer();
              continue;
            }
            pdfFilename = part.filename;
            const buf = await part.toBuffer();
            if (part.file.truncated || buf.byteLength > LIMITS.PDF_MAX_BYTES) {
              const mb = Math.round(LIMITS.PDF_MAX_BYTES / (1024 * 1024));
              return sendApiError(reply, 413, "pdf_too_large", `PDF exceeds ${mb} MB limit`);
            }
            pdfBuffer = buf;
          } else {
            rawFields[part.fieldname] = part.value;
          }
        }
      } else if (typeof request.body === "object" && request.body !== null) {
        rawFields = request.body as Record<string, unknown>;
      }

      const parsedFields = CreateLessonFieldsSchema.safeParse(rawFields);
      if (!parsedFields.success) {
        return sendApiError(reply, 400, "validation_failed", "Invalid lesson request fields");
      }

      const sourceError = validateCreateLessonSource(parsedFields.data, pdfBuffer !== null);
      if (sourceError) {
        return sendApiError(reply, 400, "validation_failed", sourceError);
      }

      const lessonId = randomUUID();
      const fields = parsedFields.data;
      const initialTitle = deriveInitialTitle(fields.prompt, pdfFilename, fields.mode);
      const traceMeta = fields.target_slides ? { target_slides: fields.target_slides } : {};

      const serveDevFixture = async (
        source: { kind: "prompt" | "pdf"; bytes?: number },
        userPrompt: string | null,
      ) => {
        try {
          await app.lessonStore.createLesson({
            id: lessonId,
            owner_id: owner.id,
            mode: fields.mode,
            language: fields.language,
            title: initialTitle,
            status: "queued",
            source_kind: "prompt",
            user_prompt: userPrompt,
            illustrations: false,
            model_trace: { fixture: true, dev_fallback: true },
          });
          await replayGoldenFixture({
            lessonId,
            ownerId: owner.id,
            mode: fields.mode,
            language: fields.language,
            store: app.lessonStore,
          });
        } catch (fallbackErr) {
          request.log.error(
            { err: fallbackErr instanceof Error ? fallbackErr.message : fallbackErr, ownerId: owner.id },
            "lessons.dev_fixture_db_fallback_failed",
          );
          const protocol = getGoldenLessonProtocol({
            lessonId,
            mode: fields.mode,
            language: fields.language,
          });
          app.lessonStore.saveDevFixtureLesson({
            id: lessonId,
            owner_id: owner.id,
            mode: fields.mode,
            language: fields.language,
            user_prompt: userPrompt,
            protocol,
          });
        }
        return reply.code(201).send({
          lesson_id: lessonId,
          status: "ready" as const,
          stream_path: `/v1/lessons/${lessonId}/stream`,
          source,
        });
      };

      // S-25: 1 active generation per owner
      const busy = await app.lessonStore.hasActiveGenerationForOwner(
        owner.id,
        "00000000-0000-0000-0000-000000000000",
      );
      if (busy) {
        request.log.warn({ ownerId: owner.id }, "lessons.owner_has_active_generation");
        return sendApiError(reply, 429, "capacity", "Another lesson is currently generating", true);
      }

      // If no live AI chains are configured in development, immediately serve a golden fixture lesson.
      const hasAiChains = app.aiRouter.hasAvailableEntries("strong") && app.aiRouter.hasAvailableEntries("fast");
      if (!hasAiChains && allowDevFixtureFallback) {
        request.log.warn({ ownerId: owner.id }, "lessons.no_ai_chains_dev_fallback");
        return serveDevFixture({ kind: pdfBuffer ? "pdf" : "prompt" }, fields.prompt ?? null);
      }

      // S-24: Durable daily quota check (fail closed on RPC error -> 503, with dev fixture fallback)
      const admin = app.lessonStore.getAdminClient();
      const { data: usageRaw, error: usageErr } = await admin.rpc("bump_usage", {
        p_owner: owner.id,
        p_lessons: 1,
      });
      const usageRow = Array.isArray(usageRaw) ? usageRaw[0] : usageRaw;
      if (usageErr || !usageRow) {
        request.log.error(
          {
            err: usageErr ? { code: usageErr.code, message: usageErr.message } : undefined,
            hasData: Boolean(usageRow),
            ownerId: owner.id,
          },
          "lessons.bump_usage_failed",
        );
        if (allowDevFixtureFallback) {
          return serveDevFixture({ kind: pdfBuffer ? "pdf" : "prompt" }, fields.prompt ?? null);
        }
        return sendApiError(reply, 503, "capacity", "Quota service unavailable", true);
      }
      const cap = owner.isAnonymous ? DAILY_QUOTAS.guest.lessons : DAILY_QUOTAS.user.lessons;
      const usedLessons = (usageRow as { lessons?: number }).lessons ?? 0;
      if (usedLessons > cap) {
        return sendApiError(reply, 429, "quota_exceeded", "Daily lesson quota exceeded");
      }

      // Mode-switch variant (`source_lesson_id`)
      if (fields.source_lesson_id) {
        const root = await app.lessonStore.getLessonForOwner(
          fields.source_lesson_id,
          owner.id,
          owner.jwt,
        );
        if (!root) {
          return sendApiError(reply, 404, "not_found", "Source lesson not found");
        }
        const rootId = root.source_lesson_id ?? root.id;
        await app.lessonStore.createLesson({
          id: lessonId,
          owner_id: owner.id,
          source_lesson_id: rootId,
          mode: fields.mode,
          language: fields.language,
          title: root.title || initialTitle,
          source_kind: root.source_kind,
          user_prompt: root.user_prompt,
          illustrations: fields.illustrations,
          pdf_storage_path: root.pdf_storage_path,
          pdf_sha256: root.pdf_sha256,
          pdf_page_count: root.pdf_page_count,
          model_trace: traceMeta,
        });

        return reply.code(201).send({
          lesson_id: lessonId,
          status: "queued" as const,
          stream_path: `/v1/lessons/${lessonId}/stream`,
          source: {
            kind: root.source_kind,
            ...(root.pdf_page_count ? { page_count: root.pdf_page_count } : {}),
          },
        });
      }

      // PDF lesson
      if (pdfBuffer !== null) {
        let pdfSha256: string;
        try {
          pdfSha256 = validatePdf(pdfBuffer).sha256;
        } catch (err) {
          if (isAppError(err)) {
            return sendApiError(reply, err.status, err.code, err.message, err.retryable);
          }
          throw err;
        }

        try {
          const storagePath = `${lessonId}/source.pdf`; // S-06: never use user filename
          await app.lessonStore.uploadPdf(storagePath, pdfBuffer);

          await app.lessonStore.createLesson({
            id: lessonId,
            owner_id: owner.id,
            mode: fields.mode,
            language: fields.language,
            title: initialTitle,
            source_kind: "pdf",
            user_prompt: fields.prompt ?? null,
            illustrations: fields.illustrations,
            pdf_storage_path: storagePath,
            pdf_sha256: pdfSha256,
            pdf_page_count: 1,
            model_trace: traceMeta,
          });
        } catch (pdfStoreErr) {
          if (allowDevFixtureFallback) {
            request.log.error(
              { err: pdfStoreErr instanceof Error ? pdfStoreErr.message : pdfStoreErr, ownerId: owner.id },
              "lessons.pdf_store_failed_dev_fallback",
            );
            return serveDevFixture({ kind: "pdf", bytes: pdfBuffer.byteLength }, fields.prompt ?? null);
          }
          throw pdfStoreErr;
        }

        return reply.code(201).send({
          lesson_id: lessonId,
          status: "queued" as const,
          stream_path: `/v1/lessons/${lessonId}/stream`,
          source: {
            kind: "pdf" as const,
            bytes: pdfBuffer.byteLength,
          },
        });
      }

      // Prompt-only lesson
      try {
        await app.lessonStore.createLesson({
          id: lessonId,
          owner_id: owner.id,
          mode: fields.mode,
          language: fields.language,
          title: initialTitle,
          source_kind: "prompt",
          user_prompt: fields.prompt ?? null,
          illustrations: fields.illustrations,
          model_trace: traceMeta,
        });
      } catch (createErr) {
        if (allowDevFixtureFallback) {
          request.log.error(
            { err: createErr instanceof Error ? createErr.message : createErr, ownerId: owner.id },
            "lessons.create_failed_dev_fallback",
          );
          return serveDevFixture({ kind: "prompt" }, fields.prompt ?? null);
        }
        throw createErr;
      }

      return reply.code(201).send({
        lesson_id: lessonId,
        status: "queued" as const,
        stream_path: `/v1/lessons/${lessonId}/stream`,
        source: { kind: "prompt" as const },
      });
    },
  );

  /**
   * GET /v1/lessons/:lessonId (§2.7 & §2.9)
   * Cross-user access -> 404 (S-21). Never returns hidden lesson notes (D7 / S-15).
   */
  r.get(
    "/v1/lessons/:lessonId",
    {
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
      schema: {
        params: LessonIdParamsSchema,
        response: {
          200: LessonDetailResponseSchema,
          401: ApiErrorSchema,
          404: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }
      const row = await app.lessonStore.getLessonForOwner(
        request.params.lessonId,
        owner.id,
        owner.jwt,
      );
      if (!row) {
        return sendApiError(reply, 404, "not_found", "Lesson not found");
      }
      const detail = app.lessonStore.toDetailResponse(row);
      try {
        const userClient = app.lessonStore.getUserClient(owner.jwt);
        const { data: qaRows } = await userClient
          .from("qa_logs")
          .select("id, request_id, question_text, answer_steps, cited_pages, created_at")
          .eq("lesson_id", row.id)
          .eq("owner_id", owner.id)
          .not("answer_steps", "is", null)
          .order("created_at", { ascending: true })
          .limit(60);

        if (Array.isArray(qaRows) && qaRows.length > 0) {
          const qaHistory: QaHistoryItem[] = [];
          for (const qr of qaRows) {
            const parsedSteps = z.array(StepSchema).safeParse(qr.answer_steps);
            const parsedItem = QaHistoryItemSchema.safeParse({
              id: qr.id,
              request_id: qr.request_id,
              question: typeof qr.question_text === "string" ? qr.question_text : null,
              answer_steps: parsedSteps.success ? parsedSteps.data : [],
              cited_pages: Array.isArray(qr.cited_pages) ? qr.cited_pages : [],
              created_at: String(qr.created_at),
            });
            if (parsedItem.success && parsedItem.data.answer_steps.length > 0) {
              qaHistory.push(parsedItem.data);
            }
          }
          if (qaHistory.length > 0) {
            detail.qa_history = qaHistory;
          }
        }
      } catch {
        /* Degrade gracefully if qa_logs is unavailable */
      }
      return reply.code(200).send(detail);
    },
  );

  /**
   * DELETE /v1/lessons/:lessonId (§2.7, D23, S-29)
   */
  r.delete(
    "/v1/lessons/:lessonId",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        params: LessonIdParamsSchema,
        response: {
          200: DeleteLessonResponseSchema,
          401: ApiErrorSchema,
          404: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }
      const deleted = await app.lessonStore.deleteLessonForOwner(
        request.params.lessonId,
        owner.id,
        owner.jwt,
      );
      if (!deleted) {
        return sendApiError(reply, 404, "not_found", "Lesson not found");
      }
      return reply.code(200).send({ deleted: true });
    },
  );

  /**
   * POST /v1/lessons/:lessonId/retry
   * Re-queues an owned failed/abandoned lesson so generation can run again without creating a duplicate row.
   */
  r.post(
    "/v1/lessons/:lessonId/retry",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        params: LessonIdParamsSchema,
        response: {
          200: LessonDetailResponseSchema,
          401: ApiErrorSchema,
          404: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }
      const updated = await app.lessonStore.requeueLessonForOwner(
        request.params.lessonId,
        owner.id,
        owner.jwt,
      );
      if (!updated) {
        return sendApiError(reply, 404, "not_found", "Lesson not found");
      }
      return reply.code(200).send(app.lessonStore.toDetailResponse(updated));
    },
  );

  /**
   * POST /v1/lessons/:lessonId/extend
   * Streams/generates 1–3 deeper follow-up slides (practice problem or next concept) onto the same board.
   */
  r.post(
    "/v1/lessons/:lessonId/extend",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        params: LessonRefParamsSchema,
        body: ExtendLessonRequestSchema,
        response: {
          200: ExtendLessonResponseSchema,
          400: ApiErrorSchema,
          401: ApiErrorSchema,
          404: ApiErrorSchema,
          503: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }

      const { lessonId } = request.params;
      const { count, focus } = request.body;

      const existingRow = UuidSchema.safeParse(lessonId).success
        ? await app.lessonStore.getLessonForOwner(lessonId, owner.id, owner.jwt)
        : null;
      const sampleMode = !existingRow ? resolveSampleMode(lessonId) : null;

      if (!existingRow && !sampleMode) {
        return sendApiError(reply, 404, "not_found", "Lesson not found");
      }

      const sampleBundle = sampleMode
        ? getGoldenLessonBundle({ lessonId, mode: sampleMode, language: "en" })
        : null;

      const protocol = existingRow?.protocol ?? sampleBundle?.protocol;
      if (!protocol) {
        return sendApiError(reply, 400, "conflict", "Lesson protocol is not ready yet");
      }

      const remaining = LIMITS.MAX_SLIDES - protocol.slides.length;
      if (remaining <= 0) {
        return sendApiError(reply, 400, "validation_failed", "Maximum slide limit reached");
      }

      const addCount = Math.min(count, remaining);
      const teacherNotes =
        (existingRow ? await app.lessonStore.getTeacherNotes(existingRow.source_lesson_id ?? existingRow.id) : null) ??
        sampleBundle?.notes;

      if (!teacherNotes) {
        return sendApiError(reply, 404, "not_found", "Teacher notes not found");
      }

      let addedSlides: Slide[] = [];
      try {
        addedSlides = await runPass2ExtendSlides({
          router: app.aiRouter,
          logger: request.log as unknown as Logger,
          mode: protocol.mode,
          language: protocol.language,
          sourceKind: protocol.source.kind,
          ...(protocol.source.page_count ? { pageCount: protocol.source.page_count } : {}),
          illustrations: Boolean(existingRow?.illustrations && env.ILLUSTRATIONS_ENABLED),
          teacherNotes,
          existingSlides: protocol.slides,
          count: addCount,
          ...(focus ? { focus } : {}),
          ...(existingRow?.user_prompt ? { userPrompt: existingRow.user_prompt } : {}),
        });
      } catch (err) {
        if (allowDevFixtureFallback || sampleMode) {
          const nextIdx = protocol.slides.length + 1;
          const sid = `s${nextIdx}`;
          const isBn = protocol.language === "bn";
          const practiceSlide: Slide = {
            id: sid,
            title: isBn ? "অনুশীলন ও গভীর ধারণা" : "Practice & Deeper Check",
            source_pages: [],
            steps: [
              {
                id: `${sid}_t1`,
                speech_text: isBn
                  ? `এবার মূল ধারণাটি যাচাই করি: ${teacherNotes.core_objective}`
                  : `Let us practice what we learned: ${teacherNotes.core_objective}`,
                canvas_actions: [
                  {
                    id: `${sid}_t1_a1`,
                    type: "write_text",
                    at: 0,
                    text: isBn ? "অনুশীলন:" : "Try a quick check:",
                    style: "heading",
                    highlight: false,
                  },
                  {
                    id: `${sid}_t1_a2`,
                    type: "write_text",
                    at: 0.4,
                    text: teacherNotes.worked_solution.steps[0]?.explanation.slice(0, 220) ?? teacherNotes.core_objective,
                    style: "body",
                    highlight: true,
                  },
                ],
                wait_for_student: false,
              },
            ],
          };
          addedSlides = [practiceSlide];
        } else {
          request.log.error(
            { lessonId, err: err instanceof Error ? err.message : "extend_failed" },
            "lessons.extend_failed",
          );
          return sendApiError(reply, 503, "ai_unavailable", "Could not generate more slides right now.", true);
        }
      }

      if (existingRow && addedSlides.length > 0) {
        const updatedProtocol = PublicLessonProtocolSchema.parse({
          ...protocol,
          slides: [...protocol.slides, ...addedSlides].slice(0, LIMITS.MAX_SLIDES),
        });
        await app.lessonStore.flushProtocol(existingRow.id, updatedProtocol);
        return reply.code(200).send({
          slides: addedSlides,
          total_slides: updatedProtocol.slides.length,
        });
      }

      return reply.code(200).send({
        slides: addedSlides,
        total_slides: protocol.slides.length + addedSlides.length,
      });
    },
  );

  /**
   * GET /v1/lessons/:lessonId/stream (§4.3 & §4.4)
   * - Ready lessons replay from stored DB protocol with ZERO model calls (D14).
   * - Queued lessons atomically claim and launch `lessonRunner`.
   * - Supports `Last-Event-ID` reconnect and 15 s `ping` heartbeat.
   */
  r.get(
    "/v1/lessons/:lessonId/stream",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        params: LessonIdParamsSchema,
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) {
        return sendApiError(reply, 401, "unauthorized", "Please sign in again.");
      }
      const lesson = await app.lessonStore.getLessonForOwner(
        request.params.lessonId,
        owner.id,
        owner.jwt,
      );
      if (!lesson) {
        return sendApiError(reply, 404, "not_found", "Lesson not found");
      }

      const rawLastId = request.headers["last-event-id"];
      const parsedLastId =
        typeof rawLastId === "string" && /^\d+$/.test(rawLastId.trim())
          ? Number.parseInt(rawLastId.trim(), 10)
          : 0;

      const inheritedHeaders = reply.getHeaders() as OutgoingHttpHeaders;
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        ...inheritedHeaders,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders();

      const writeFrame = (seq: number, event: SseEvent): void => {
        if (res.writableEnded) return;
        const validated = SseEventSchema.parse(event);
        res.write(`id: ${seq}\nevent: ${validated.event}\ndata: ${JSON.stringify(validated.data)}\n\n`);
      };

      // D14: Ready lessons replay straight from stored protocol with zero model calls
      if (lesson.status === "ready" && lesson.protocol) {
        let seq = 0;
        const emitReplay = (ev: SseEvent) => {
          seq += 1;
          if (seq > parsedLastId) writeFrame(seq, ev);
        };

        const isFixture = lesson.model_trace?.fixture === true;
        emitReplay({
          event: "lesson.meta",
          data: {
            lesson_id: lesson.id,
            title: lesson.protocol.title,
            mode: lesson.protocol.mode,
            language: lesson.protocol.language,
            fixture: isFixture,
          },
        });

        let stepCount = 0;
        lesson.protocol.slides.forEach((slide, slideIndex) => {
          emitReplay({
            event: "slide",
            data: {
              slide_index: slideIndex,
              slide: {
                id: slide.id,
                title: slide.title,
                source_pages: slide.source_pages,
                ...(slide.illustration ? { illustration: slide.illustration } : {}),
              },
            },
          });
          slide.steps.forEach((step, stepIndex) => {
            stepCount += 1;
            emitReplay({
              event: "step",
              data: {
                slide_index: slideIndex,
                step_index: stepIndex,
                step,
              },
            });
          });
        });

        emitReplay({
          event: "lesson.done",
          data: {
            slide_count: lesson.protocol.slides.length,
            step_count: stepCount,
          },
        });
        res.end();
        return;
      }

      if (lesson.status === "failed") {
        const code = (lesson.error_code as ErrorCode | null) ?? "generation_failed";
        writeFrame(1, {
          event: "error",
          data: {
            code,
            message_key: `error.${code}`,
            retryable: false,
          },
        });
        res.end();
        return;
      }

      // Live generation stream via LessonStreamHub
      let latestSeq = parsedLastId;
      let cleaned = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;

      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
        unsubscribe?.();
        unsubscribe = null;
      };

      unsubscribe = app.lessonHub.subscribe(
        lesson.id,
        owner.id,
        parsedLastId,
        (frame) => {
          latestSeq = frame.seq;
          writeFrame(frame.seq, frame.event);
          if (frame.event.event === "lesson.done" || frame.event.event === "error") {
            cleanup();
            if (!res.writableEnded) res.end();
          }
        },
      );

      if (!unsubscribe) {
        cleanup();
        writeFrame(1, {
          event: "error",
          data: {
            code: "capacity",
            message_key: "error.capacity",
            retryable: true,
          },
        });
        res.end();
        return;
      }

      if (!cleaned) {
        heartbeat = setInterval(() => {
          if (res.writableEnded) return;
          latestSeq += 1;
          writeFrame(latestSeq, { event: "ping", data: {} });
        }, 15_000);
        heartbeat.unref();

        request.raw.on("close", cleanup);
        request.raw.on("error", cleanup);
      }

      if (
        lesson.status === "queued" ||
        ((lesson.status === "ingesting" || lesson.status === "planning" || lesson.status === "streaming") &&
          !app.lessonHub.hasActiveChannel(lesson.id))
      ) {
        if (lesson.status !== "queued") {
          await app.lessonStore.requeueLessonForOwner(lesson.id, owner.id, owner.jwt);
        }
        app.lessonRunner.startBackground(lesson.id, owner.id, { isAnonymous: owner.isAnonymous });
      }
    },
  );
};
