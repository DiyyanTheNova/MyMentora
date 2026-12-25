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
import { sha256Hex } from "../lib/hash";
import type { Logger } from "../lib/logger";
import type { Env } from "../config/env";
import { getGoldenLessonBundle, getGoldenLessonProtocol } from "../fixtures";
import { resolveByokOverride, setEphemeralLessonByok } from "../services/ai/byok";
import { runPass2ExtendSlides } from "../services/ai/pass2-stepper";
import { chunkPages } from "../services/ingest/chunker";
import { storeChunks } from "../services/ingest/embed";
import { maxPagesFor, validatePdf } from "../services/ingest/pdf-validate";
import { sanitizeText } from "../services/ingest/sanitize";
import {
  detectStudyFileKind,
  extractStudyFileText,
  normalizeStudyImage,
  runWithIngestSlot,
} from "../services/ingest/study-file";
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

function defaultPromptForFile(language: "en" | "bn" | "banglish"): string {
  return language === "bn"
    ? "আপলোড করা ফাইলটি ধাপে ধাপে সহজভাবে শেখাও"
    : "Teach this uploaded study material step by step";
}

function deriveInitialTitle(prompt?: string, filename?: string, mode: Mode = "topic_explainer"): string {
  const cleanPrompt = (prompt ?? "").replace(/\s+/g, " ").trim();
  if (cleanPrompt.length > 0) return cleanPrompt.slice(0, 70);
  if (filename) {
    const base = filename
      .replace(/^.*[/\\]/, "")
      .replace(/\.(pdf|docx|pptx|txt|png|jpe?g|webp)$/i, "")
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
      bodyLimit: 512 * 1024,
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
      let uploadedBuffer: Buffer | null = null;
      let uploadedFilename: string | undefined;
      let uploadedMime: string | undefined;

      if (request.isMultipart()) {
        const parts = request.parts({
          limits: {
            fileSize: LIMITS.STUDY_FILE_MAX_BYTES,
            files: 1,
            fields: 9,
            parts: 11,
          },
        });

        for await (const part of parts) {
          if (part.type === "file") {
            if (part.fieldname !== "pdf" && part.fieldname !== "file") {
              await part.toBuffer();
              continue;
            }
            uploadedFilename = part.filename;
            uploadedMime = part.mimetype;
            const buf = await part.toBuffer();
            if (part.file.truncated || buf.byteLength > LIMITS.STUDY_FILE_MAX_BYTES) {
              const mb = Math.round(LIMITS.STUDY_FILE_MAX_BYTES / (1024 * 1024));
              return sendApiError(reply, 413, "file_too_large", `File exceeds ${mb} MB limit`);
            }
            uploadedBuffer = buf;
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

      const sourceError = validateCreateLessonSource(parsedFields.data, uploadedBuffer !== null);
      if (sourceError) {
        return sendApiError(reply, 400, "validation_failed", sourceError);
      }

      const lessonId = randomUUID();
      const fields = parsedFields.data;
      const byokOverride = resolveByokOverride(rawFields, request.headers);
      if (byokOverride) {
        // Ephemeral in-memory handoff only: never written to Postgres or Pino logs.
        setEphemeralLessonByok(lessonId, byokOverride);
      }
      // Drop raw BYOK key reference immediately from rawFields.
      delete rawFields.byokApiKey;
      const effectivePrompt =
        fields.prompt?.trim() ||
        (uploadedBuffer !== null || fields.extracted_document ? defaultPromptForFile(fields.language) : undefined);
      const initialTitle = deriveInitialTitle(
        fields.prompt,
        uploadedFilename ?? fields.extracted_document?.fileName,
        fields.mode,
      );
      const traceMeta = fields.target_slides ? { target_slides: fields.target_slides } : {};

      const serveDevFixture = async (
        source: {
          kind: "pdf" | "prompt";
          file_kind?: "pdf" | "image" | "txt" | "docx" | "pptx";
          bytes?: number;
          page_count?: number;
        },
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
        return serveDevFixture({ kind: uploadedBuffer ? "pdf" : "prompt" }, effectivePrompt ?? null);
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
          return serveDevFixture({ kind: uploadedBuffer ? "pdf" : "prompt" }, effectivePrompt ?? null);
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

      // Uploaded study file lesson (PDF, Image, TXT, DOCX, PPTX)
      if (uploadedBuffer !== null) {
        let fileKind: "pdf" | "image" | "txt" | "docx" | "pptx";
        try {
          fileKind = detectStudyFileKind(uploadedBuffer, uploadedFilename, uploadedMime);
        } catch (err) {
          if (isAppError(err)) {
            return sendApiError(reply, err.status, err.code, err.message, err.retryable);
          }
          throw err;
        }

        // PDF: keep existing isolated worker_threads PDF + Vision OCR pipeline intact.
        if (fileKind === "pdf") {
          let pdfSha256: string;
          try {
            pdfSha256 = validatePdf(uploadedBuffer).sha256;
          } catch (err) {
            if (isAppError(err)) {
              return sendApiError(reply, err.status, err.code, err.message, err.retryable);
            }
            throw err;
          }

          try {
            const storagePath = `${lessonId}/source.pdf`; // S-06: never use user filename
            await app.lessonStore.uploadPdf(storagePath, uploadedBuffer);

            await app.lessonStore.createLesson({
              id: lessonId,
              owner_id: owner.id,
              mode: fields.mode,
              language: fields.language,
              title: initialTitle,
              source_kind: "pdf",
              user_prompt: effectivePrompt ?? null,
              illustrations: fields.illustrations,
              pdf_storage_path: storagePath,
              pdf_sha256: pdfSha256,
              pdf_page_count: 1,
              model_trace: { ...traceMeta, file_kind: "pdf" },
            });
          } catch (pdfStoreErr) {
            if (allowDevFixtureFallback) {
              request.log.error(
                { err: pdfStoreErr instanceof Error ? pdfStoreErr.message : pdfStoreErr, ownerId: owner.id },
                "lessons.pdf_store_failed_dev_fallback",
              );
              return serveDevFixture(
                { kind: "pdf", file_kind: "pdf", bytes: uploadedBuffer.byteLength },
                effectivePrompt ?? null,
              );
            }
            throw pdfStoreErr;
          }

          return reply.code(201).send({
            lesson_id: lessonId,
            status: "queued" as const,
            stream_path: `/v1/lessons/${lessonId}/stream`,
            source: {
              kind: "pdf" as const,
              file_kind: "pdf" as const,
              bytes: uploadedBuffer.byteLength,
            },
          });
        }

        // Image (JPG/PNG/WebP): validate & normalize to PNG under INGEST_CONCURRENCY=1, store in lesson-pdfs bucket, OCR inside lesson-runner.
        if (fileKind === "image") {
          let imgSha256: string;
          let png: Buffer;
          const imgBytes = uploadedBuffer.byteLength;
          try {
            const norm = await runWithIngestSlot(() => normalizeStudyImage(uploadedBuffer!));
            imgSha256 = norm.sha256;
            png = norm.png;
            uploadedBuffer = null; // release raw upload buffer immediately (512 MB safe)
          } catch (err) {
            uploadedBuffer = null;
            if (isAppError(err)) {
              return sendApiError(reply, err.status, err.code, err.message, err.retryable);
            }
            throw err;
          }

          try {
            const storagePath = `${lessonId}/source.png`;
            await app.lessonStore.uploadPng(storagePath, png);

            await app.lessonStore.createLesson({
              id: lessonId,
              owner_id: owner.id,
              mode: fields.mode,
              language: fields.language,
              title: initialTitle,
              source_kind: "prompt",
              user_prompt: effectivePrompt ?? null,
              illustrations: fields.illustrations,
              pdf_storage_path: storagePath,
              pdf_sha256: imgSha256,
              pdf_page_count: 1,
              model_trace: { ...traceMeta, file_kind: "image" },
            });
          } catch (imgStoreErr) {
            if (allowDevFixtureFallback) {
              request.log.error(
                { err: imgStoreErr instanceof Error ? imgStoreErr.message : imgStoreErr, ownerId: owner.id },
                "lessons.image_store_failed_dev_fallback",
              );
              return serveDevFixture(
                { kind: "prompt", file_kind: "image", bytes: imgBytes, page_count: 1 },
                effectivePrompt ?? null,
              );
            }
            throw imgStoreErr;
          }

          return reply.code(201).send({
            lesson_id: lessonId,
            status: "queued" as const,
            stream_path: `/v1/lessons/${lessonId}/stream`,
            source: {
              kind: "prompt" as const,
              file_kind: "image" as const,
              page_count: 1,
              bytes: imgBytes,
            },
          });
        }

        // TXT / DOCX / PPTX: safe in-memory extraction under INGEST_CONCURRENCY=1 + sanitization + chunking.
        let extracted;
        const rawBytesLen = uploadedBuffer.byteLength;
        try {
          extracted = await runWithIngestSlot(async () =>
            extractStudyFileText(fileKind, uploadedBuffer!, maxPagesFor(owner.isAnonymous)),
          );
          uploadedBuffer = null; // release raw archive/file buffer immediately (512 MB safe)
        } catch (err) {
          uploadedBuffer = null;
          if (isAppError(err)) {
            return sendApiError(reply, err.status, err.code, err.message, err.retryable);
          }
          throw err;
        }

        try {
          await app.lessonStore.createLesson({
            id: lessonId,
            owner_id: owner.id,
            mode: fields.mode,
            language: fields.language,
            title: initialTitle,
            source_kind: "prompt",
            user_prompt: effectivePrompt ?? null,
            illustrations: fields.illustrations,
            pdf_sha256: extracted.sha256,
            pdf_page_count: extracted.pageCount,
            model_trace: {
              ...traceMeta,
              file_kind: fileKind,
              injection_suspected: extracted.injectionSuspected,
            },
          });
          const chunks = chunkPages(extracted.pages.map((p) => ({ page: p.page, text: p.text }))).map((c) => ({
            ...c,
            source: "text_layer" as const,
            ocrConfidence: null,
          }));
          await storeChunks(admin, { lessonId, ownerId: owner.id, chunks, vectors: null });
        } catch (fileStoreErr) {
          if (allowDevFixtureFallback) {
            request.log.error(
              { err: fileStoreErr instanceof Error ? fileStoreErr.message : fileStoreErr, ownerId: owner.id },
              "lessons.study_file_store_failed_dev_fallback",
            );
            return serveDevFixture(
              {
                kind: "prompt",
                file_kind: fileKind,
                bytes: rawBytesLen,
                page_count: extracted.pageCount,
              },
              effectivePrompt ?? null,
            );
          }
          throw fileStoreErr;
        }

        return reply.code(201).send({
          lesson_id: lessonId,
          status: "queued" as const,
          stream_path: `/v1/lessons/${lessonId}/stream`,
          source: {
            kind: "prompt" as const,
            file_kind: fileKind,
            page_count: extracted.pageCount,
            bytes: rawBytesLen,
          },
        });
      }

      // Client-extracted study document (browser pdfjs-dist / TXT / DOCX / PPTX — zero Render Free PDF RAM usage).
      if (uploadedBuffer === null && fields.extracted_document) {
        const doc = fields.extracted_document;
        let injectionSuspected = false;
        const sanitizedChunks = doc.chunks.map((c) => {
          const clean = sanitizeText(c.text, { maxChars: 4000 });
          if (clean.injectionSuspected) injectionSuspected = true;
          return {
            page: c.page,
            chunkIndex: c.index,
            content: clean.text,
            tokenCount: Math.max(1, Math.round(clean.text.length / 4)),
            source: "text_layer" as const,
            ocrConfidence: null,
          };
        }).filter((c) => c.content.length > 0);

        const docHash = sha256Hex(`${doc.fileName}|${doc.pageCount}|${doc.text.slice(0, 5000)}`);
        try {
          await app.lessonStore.createLesson({
            id: lessonId,
            owner_id: owner.id,
            mode: fields.mode,
            language: fields.language,
            title: initialTitle,
            source_kind: "prompt",
            user_prompt: effectivePrompt ?? null,
            illustrations: fields.illustrations,
            pdf_sha256: docHash,
            pdf_page_count: doc.pageCount,
            model_trace: {
              ...traceMeta,
              file_kind: "client_extracted",
              injection_suspected: injectionSuspected,
            },
          });
          if (sanitizedChunks.length > 0) {
            await storeChunks(admin, {
              lessonId,
              ownerId: owner.id,
              chunks: sanitizedChunks,
              vectors: null,
            });
          }
        } catch (clientDocErr) {
          if (allowDevFixtureFallback) {
            request.log.error(
              { err: clientDocErr instanceof Error ? clientDocErr.message : clientDocErr, ownerId: owner.id },
              "lessons.client_extracted_store_failed_dev_fallback",
            );
            return serveDevFixture(
              { kind: "prompt", page_count: doc.pageCount, bytes: doc.text.length },
              effectivePrompt ?? null,
            );
          }
          throw clientDocErr;
        }

        return reply.code(201).send({
          lesson_id: lessonId,
          status: "queued" as const,
          stream_path: `/v1/lessons/${lessonId}/stream`,
          source: {
            kind: "prompt" as const,
            page_count: doc.pageCount,
            bytes: doc.text.length,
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
