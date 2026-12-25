// ---- Path: /apps/api/src/routes/qa.ts ----
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import {
  LIMITS,
  QaAnswerMetaSchema,
  QaRequestMetaSchema,
  resolveDemoSlug,
  resolveSampleMode,
  UuidSchema,
  type QaAnswerMeta,
  type RetrievalMode,
  type Step,
} from "@tutor/shared";
import type { Env } from "../config/env";
import { getDemoLessonBundle, getGoldenLessonBundle } from "../fixtures";
import { RawSse } from "../lib/sse-writer";
import { inspectPng, reencodePng } from "../lib/png-validate";
import { providerErrorCode, sendError, sseErrorData } from "../lib/respond-error";
import { chargeUsage } from "../lib/usage";
import { createByokRouter, resolveByokOverride } from "../services/ai/byok";
import { describeBoardUpTo, inspectCircle, type CircleFindings } from "../services/ai/circle-inspect";
import { ProviderError } from "../services/ai/provider";
import { retrieveForQa } from "../services/ai/qa-ports";
import { streamQaAnswer } from "../services/ai/qa-stream";
import { canEnableGoogleSearch, runGoogleSearch } from "../services/ai/tools/google-search";
import { sanitizeText } from "../services/ingest/sanitize";
import { loadOwnedLesson, parseLooseProtocol, resolveClients, type LessonRow } from "../services/lessons/access";
import {
  getSampleSocraticState,
  QaStore,
  saveSampleQaSteps,
  saveSampleSocraticState,
  type ExistingQa,
  type PrivateLessonData,
} from "../services/lessons/qa-store";

export interface QaRoutesOptions {
  env: Env;
}

const STALE_PENDING_MS = 120_000;

interface QaInput {
  metaRaw: unknown;
  snapshot: Buffer | null;
  tooLarge: boolean;
  snapshotMime: string;
}

async function readQaInput(request: FastifyRequest): Promise<QaInput> {
  if (!request.isMultipart()) {
    return { metaRaw: request.body, snapshot: null, tooLarge: false, snapshotMime: "" };
  }
  let metaRaw: unknown;
  let snapshot: Buffer | null = null;
  let snapshotMime = "";
  let tooLarge = false;
  for await (const part of request.parts({
    limits: { fileSize: LIMITS.QA_PNG_MAX_BYTES, files: 1, fields: 2, parts: 3 },
  })) {
    if (part.type === "file") {
      // `snapshot` is the locked contract name; `board_png` is accepted as an alias.
      if ((part.fieldname === "snapshot" || part.fieldname === "board_png") && snapshot === null) {
        snapshotMime = part.mimetype.toLowerCase();
        try {
          snapshot = await part.toBuffer();
        } catch {
          tooLarge = true;
        }
      } else {
        part.file.resume();
      }
    } else if (part.fieldname === "meta" && typeof part.value === "string") {
      try {
        metaRaw = JSON.parse(part.value);
      } catch {
        metaRaw = undefined;
      }
    }
  }
  return { metaRaw, snapshot, tooLarge, snapshotMime };
}

/** S-28: a finished request_id replays the stored answer with ZERO model calls. */
function replayStored(
  reply: FastifyReply,
  requestId: string,
  existing: ExistingQa,
): FastifyReply | null {
  const steps = Array.isArray(existing.answerSteps) ? (existing.answerSteps as Step[]) : null;
  const meta = QaAnswerMetaSchema.safeParse(existing.answerMeta);
  if (!steps || !meta.success) return null;

  const sse = new RawSse(reply);
  sse.start();
  sse.send({ event: "qa.accepted", data: { request_id: requestId, used_vision: meta.data.used_vision } });
  steps.forEach((step, n) => {
    sse.send({ event: "qa.step", data: { request_id: requestId, n, step } });
  });
  sse.send({ event: "qa.done", data: { request_id: requestId, meta: meta.data } });
  sse.close();
  return reply;
}

export const qaRoutes: FastifyPluginAsync<QaRoutesOptions> = async (app, { env }) => {
  const allowDevFallback = env.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK;

  app.post(
    "/v1/qa",
    {
      bodyLimit: Math.ceil(4.5 * 1024 * 1024),
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const owner = request.owner;

      /* ───── 1. parse + validate (JSON errors only: nothing is hijacked yet) ───── */
      const input = await readQaInput(request);
      if (input.tooLarge) return sendError(reply, request, "image_invalid", 413);

      const byok = resolveByokOverride(input.metaRaw, request.headers);
      if (input.metaRaw && typeof input.metaRaw === "object") {
        delete (input.metaRaw as Record<string, unknown>).byokApiKey;
      }

      const parsed = QaRequestMetaSchema.safeParse(input.metaRaw);
      if (!parsed.success) {
        if (!owner) return sendError(reply, request, "unauthorized");
        return sendError(reply, request, "validation_failed");
      }
      const meta = parsed.data;
      if (meta.kind === "circle" && input.snapshot === null) return sendError(reply, request, "image_invalid");
      if (meta.kind !== "circle" && input.snapshot !== null) return sendError(reply, request, "validation_failed");

      /* ───── 2. ownership (RLS client → 404, never 403; built-in public demos work without auth) ───── */
      const isUuidLesson = UuidSchema.safeParse(meta.lesson_id).success;
      const sampleMode = resolveSampleMode(meta.lesson_id);
      const isPublicDemo = !isUuidLesson && sampleMode !== null;

      // User-owned Postgres lessons ALWAYS require a valid Supabase session.
      if (!owner && !isPublicDemo) return sendError(reply, request, "unauthorized");
      const ownerKey = owner?.id ?? `anon:${request.ip}`;

      const { admin, user: makeUser } = resolveClients(app);
      const user = owner ? makeUser(owner.jwt) : null;

      let lesson: LessonRow | null = null;
      let samplePriv: PrivateLessonData | null = null;
      let isSample = false;

      if (isUuidLesson && owner && user) {
        lesson = await loadOwnedLesson(user, meta.lesson_id);
        if (!lesson && app.lessonStore) {
          const fallbackRow = await app.lessonStore.getLessonForOwner(meta.lesson_id, owner.id, owner.jwt);
          if (fallbackRow) {
            lesson = {
              id: fallbackRow.id,
              mode: fallbackRow.mode,
              language: fallbackRow.language,
              sourceKind: fallbackRow.source_kind,
              sourceLessonId: fallbackRow.source_lesson_id,
              protocol: parseLooseProtocol(fallbackRow.protocol),
            };
            if (fallbackRow.model_trace?.fixture === true) {
              isSample = true;
              const bundle = getGoldenLessonBundle({
                lessonId: fallbackRow.id,
                mode: fallbackRow.mode,
                language: fallbackRow.language,
              });
              samplePriv = {
                notes: bundle.notes,
                socraticState: getSampleSocraticState(ownerKey, fallbackRow.mode),
              };
            }
          }
        }
      }

      if (!lesson && sampleMode) {
        isSample = true;
        const demoSlug = resolveDemoSlug(meta.lesson_id);
        const bundle = demoSlug
          ? getDemoLessonBundle({ slug: demoSlug, lessonId: meta.lesson_id })
          : getGoldenLessonBundle({
              lessonId: meta.lesson_id,
              mode: sampleMode,
              language: meta.language,
            });
        lesson = {
          id: meta.lesson_id,
          mode: bundle.protocol.mode,
          language: bundle.protocol.language,
          sourceKind: "prompt",
          sourceLessonId: null,
          protocol: parseLooseProtocol(bundle.protocol),
        };
        samplePriv = {
          notes: bundle.notes,
          socraticState: getSampleSocraticState(ownerKey, bundle.protocol.mode),
        };
      }

      if (!lesson) return sendError(reply, request, "not_found");
      if (!lesson.protocol) return sendError(reply, request, "conflict");

      // D12: the client sent a POINTER; the slide data comes from the database.
      const slide = lesson.protocol.slides[meta.pointer.slide_index];
      const pointerStep = slide?.steps[meta.pointer.step_index];
      if (!slide || !pointerStep) return sendError(reply, request, "validation_failed");

      const store = user ? new QaStore(admin, user) : null;

      /* ───── 3. idempotency (S-28) ───── */
      if (!isSample && store && owner) {
        const existing = await store.findExisting(owner.id, meta.request_id);
        if (existing) {
          if (existing.answerMeta !== null) {
            const replayed = replayStored(reply, meta.request_id, existing);
            if (replayed) return replayed;
            await store.remove(owner.id, meta.request_id); // stored row unusable → regenerate
          } else if (Date.now() - Date.parse(existing.createdAt) < STALE_PENDING_MS) {
            return sendError(reply, request, "conflict");
          } else {
            await store.remove(owner.id, meta.request_id); // stale pending row from a crashed run
          }
        }
      }

      /* ───── 4. snapshot: magic bytes + dims, then re-encode in memory (S-27 / D22) ───── */
      let png: Buffer | null = null;
      if (input.snapshot) {
        if (input.snapshotMime !== "image/png") return sendError(reply, request, "image_invalid");
        const check = inspectPng(input.snapshot, {
          maxBytes: LIMITS.QA_PNG_MAX_BYTES,
          minDim: LIMITS.QA_PNG_MIN_DIM,
          maxDim: LIMITS.QA_PNG_MAX_DIM,
        });
        if (!check.ok) return sendError(reply, request, "image_invalid", check.reason === "too_large" ? 413 : 400);
        try {
          png = (await reencodePng(input.snapshot)).data;
        } catch {
          return sendError(reply, request, "image_invalid");
        }
      }

      /* ───── 5. private lesson data + server-authoritative hint ladder (§4.6) ───── */
      const priv = samplePriv ?? (store && owner ? await store.loadPrivate(lesson.id, owner.id) : { notes: null, socraticState: {} });
      const socratic = lesson.mode === "socratic_helper";
      const stateKey = `${meta.pointer.slide_index}:${meta.pointer.step_index}`;
      const prior = priv.socraticState[stateKey] ?? { hint_level: 0, resolved: false };

      if (meta.reveal_solution && !socratic) return sendError(reply, request, "validation_failed");
      if (meta.reveal_solution && prior.hint_level < 1) return sendError(reply, request, "forbidden");

      const hintLevel = !socratic
        ? 0
        : meta.reveal_solution
          ? LIMITS.MAX_HINT_LEVEL
          : Math.min(prior.hint_level + 1, LIMITS.MAX_HINT_LEVEL);

      /* ───── 6. claim the request_id, then charge the quota ───── */
      if (!isSample && store && owner) {
        const inserted = await store.insertPending({
          lesson_id: lesson.id,
          owner_id: owner.id,
          request_id: meta.request_id,
          slide_index: meta.pointer.slide_index,
          step_index: meta.pointer.step_index,
          input_kind: meta.kind,
          context: meta.context,
          language: meta.language,
          question_text: meta.question_text ?? null,
          transcript_confidence: meta.transcript_confidence ?? null,
          snapshot_meta: meta.snapshot ?? null, // metadata only — the PNG is never stored
        });
        if (inserted === "duplicate") return sendError(reply, request, "conflict");
      }

      if (owner) {
        const charge = await chargeUsage(admin, owner, "qa", 1, request.log);
        if (charge === "exceeded") {
          if (!isSample && store) await store.remove(owner.id, meta.request_id);
          return sendError(reply, request, "quota_exceeded");
        }
        if (charge === "unavailable" && !allowDevFallback) {
          if (!isSample && store) await store.remove(owner.id, meta.request_id);
          return sendError(reply, request, "capacity");
        }
      }

      /* ───── 7. from here on: SSE (errors become `error` events) ───── */
      const sse = new RawSse(reply);
      sse.start();
      const startedAt = Date.now();
      let completed = false;

      try {
        const signal = sse.abort.signal;
        const qaRouter = byok ? createByokRouter(app.aiRouter, byok, request.log) : app.aiRouter;

        // Vision first (R3), on the vision chain; any failure degrades to a text-only turn.
        const board = describeBoardUpTo(lesson.protocol, meta.pointer);
        let findings: CircleFindings | null = null;
        const visionEntries: string[] = [];
        if (png) {
          const seen = await inspectCircle({
            router: qaRouter,
            logger: request.log,
            png,
            question: meta.question_text ?? "",
            board,
            signal,
          });
          if (seen) {
            findings = seen.findings;
            for (const t of seen.traces) visionEntries.push(t.entry);
          }
        }
        png = null; // D22: drop the bytes as soon as inspection is done

        const question =
          meta.question_text ??
          (findings && findings.transcribed_text.length > 0 ? findings.transcribed_text : "Please explain the part I circled.");

        // RAG ladder through the user client (S-21); falls back to sanitized client IndexedDB excerpts if supplied.
        const pageHint = slide.source_pages.length > 0 ? slide.source_pages : (priv.notes?.source_pages_used ?? []);
        let retrieval: { mode: RetrievalMode; chunks: { page: number; content: string }[] } =
          lesson.sourceKind === "pdf" && user
            ? await retrieveForQa({
                router: app.aiRouter,
                user,
                logger: request.log,
                lessonId: lesson.id,
                question,
                embedModel: env.EMBED_MODEL ?? "",
                pageHint,
              })
            : { mode: "none", chunks: [] };

        if (retrieval.chunks.length === 0 && meta.local_context_chunks && meta.local_context_chunks.length > 0) {
          const cleanLocal = meta.local_context_chunks
            .map((c) => ({ page: c.page, content: sanitizeText(c.text, { maxChars: 1500 }).text }))
            .filter((c) => c.content.length > 0);
          if (cleanLocal.length > 0) {
            retrieval = { mode: "keyword", chunks: cleanLocal };
          }
        }

        sse.send({ event: "qa.accepted", data: { request_id: meta.request_id, used_vision: findings !== null } });

        if (retrieval.chunks.length > 0) {
          sse.send({ event: "tool_activity", data: { tool: "search_lesson_pdf", label: "Searched lesson PDF" } });
        }

        let groundingLinks: Array<{ title: string; url: string }> = [];
        const geminiFastModel = env.fastChain.find((c) => c.provider === "gemini")?.model;
        if (
          geminiFastModel &&
          env.GEMINI_API_KEY &&
          canEnableGoogleSearch({
            googleSearch: lesson.sourceKind === "prompt",
            hasUntrustedPdfText: lesson.sourceKind === "pdf",
          })
        ) {
          try {
            const grounded = await runGoogleSearch({
              apiKey: env.GEMINI_API_KEY,
              baseUrl: env.GEMINI_BASE_URL,
              model: geminiFastModel,
              query: question,
              hasUntrustedPdfText: false,
              signal,
            });
            if (grounded && grounded.sources.length > 0) {
              groundingLinks = grounded.sources.slice(0, 5).map((s) => ({ title: s.title, url: s.uri }));
              sse.send({ event: "tool_activity", data: { tool: "google_search", label: "Browsed web" } });
            }
          } catch {
            /* graceful degrade when grounding fails */
          }
        }

        const steps: Step[] = [];
        let done: { meta: { expects_reply: boolean; resolved: boolean }; entries: string[]; escalated: boolean; leakSubstituted: boolean } | null =
          null;

        try {
          for await (const ev of streamQaAnswer({
            router: qaRouter,
            logger: request.log,
            mode: lesson.mode,
            language: meta.language,
            context: meta.context,
            question,
            findings,
            boardDescription: board.text,
            boardSummary: priv.notes?.board_summary ?? null,
            notes: priv.notes,
            chunks: retrieval.chunks,
            hintLevel,
            reveal: meta.reveal_solution,
            signal,
          })) {
            if (ev.kind === "step") {
              steps.push(ev.step);
              // Persist BEFORE emitting so /v1/tts can already resolve this qa step.
              if (isSample) {
                saveSampleQaSteps(ownerKey, meta.request_id, [...steps]);
              } else if (store && owner) {
                await store.saveSteps(owner.id, meta.request_id, steps);
              }
              sse.send({ event: "qa.step", data: { request_id: meta.request_id, n: ev.n, step: ev.step } });
            } else {
              done = ev;
            }
          }
        } catch (aiErr) {
          const isByokErr =
            byok !== null &&
            aiErr instanceof ProviderError &&
            ((aiErr.kind === "bad_request" && (aiErr.status === 401 || aiErr.status === 403)) ||
              aiErr.kind === "rate_limited");
          if ((allowDevFallback || isSample) && steps.length === 0 && !isByokErr) {
            const fallbackSpeech =
              meta.language === "bn"
                ? `এই ধাপের মূল ধারণা: ${pointerStep.speech_text}`
                : `Here is how this step works: ${pointerStep.speech_text}`;
            const fallbackStep: Step = {
              id: `qa_fallback_${meta.request_id.slice(0, 8)}`,
              speech_text: fallbackSpeech.slice(0, LIMITS.SPEECH_TEXT_MAX),
              canvas_actions: [
                {
                  id: `qa_txt_${meta.request_id.slice(0, 8)}`,
                  type: "write_text",
                  at: 0,
                  text: fallbackSpeech.slice(0, LIMITS.SPEECH_TEXT_MAX),
                  style: "handwritten_note",
                  highlight: false,
                },
              ],
              wait_for_student: false,
            };
            steps.push(fallbackStep);
            if (isSample) saveSampleQaSteps(ownerKey, meta.request_id, steps);
            else if (store && owner) await store.saveSteps(owner.id, meta.request_id, steps).catch(() => undefined);
            sse.send({ event: "qa.step", data: { request_id: meta.request_id, n: 0, step: fallbackStep } });
            done = {
              meta: { expects_reply: false, resolved: false },
              entries: ["dev:fallback"],
              escalated: false,
              leakSubstituted: false,
            };
            request.log.warn(
              { err: aiErr instanceof Error ? aiErr.message : "qa_ai_unavailable" },
              "qa.dev_fallback_used",
            );
          } else {
            throw aiErr;
          }
        }
        if (!done || steps.length === 0) throw new ProviderError("invalid_output", 200, undefined, "qa_empty");

        const resolved = done.meta.resolved || meta.reveal_solution;
        const citedPages = [...new Set(retrieval.chunks.map((c) => c.page))]
          .filter((p) => Number.isInteger(p) && p >= 1 && p <= LIMITS.PDF_MAX_PAGES_USER)
          .slice(0, 6);

        const answerMeta: QaAnswerMeta = QaAnswerMetaSchema.parse({
          expects_reply: resolved ? false : done.meta.expects_reply,
          resolved,
          hint_level: hintLevel,
          cited_pages: citedPages,
          used_vision: findings !== null,
          grounded_in_source: retrieval.chunks.length > 0 || groundingLinks.length > 0,
          retrieval: retrieval.chunks.length > 0 ? retrieval.mode : "none",
          ...(groundingLinks.length > 0 ? { grounding_links: groundingLinks } : {}),
        });

        if (isSample && sampleMode) {
          saveSampleQaSteps(ownerKey, meta.request_id, steps);
          if (socratic) {
            saveSampleSocraticState(ownerKey, sampleMode, {
              ...priv.socraticState,
              [stateKey]: { hint_level: hintLevel, resolved },
            });
          }
        } else if (store && owner) {
          await store.finalize(owner.id, meta.request_id, {
            answer_steps: steps,
            answer_meta: answerMeta,
            retrieval: answerMeta.retrieval,
            cited_pages: citedPages,
            model_trace: {
              tier_entries: done.entries,
              vision_entries: visionEntries,
              escalated: done.escalated,
              leak_substituted: done.leakSubstituted,
              used_vision: findings !== null,
            },
            latency_ms: Date.now() - startedAt,
          });

          if (socratic) {
            await store.saveSocraticState(lesson.id, owner.id, {
              ...priv.socraticState,
              [stateKey]: { hint_level: hintLevel, resolved },
            });
          }
        }

        completed = true;
        sse.send({ event: "qa.done", data: { request_id: meta.request_id, meta: answerMeta } });
      } catch (err) {
        if (!sse.abort.signal.aborted) {
          const isByokAuthErr =
            byok !== null &&
            err instanceof ProviderError &&
            err.kind === "bad_request" &&
            (err.status === 401 || err.status === 403);
          const isByokQuotaErr =
            byok !== null &&
            err instanceof ProviderError &&
            err.kind === "rate_limited";
          const code = isByokAuthErr
            ? "unauthorized"
            : isByokQuotaErr
              ? "quota_exceeded"
              : providerErrorCode(err);
          const detail = err instanceof Error ? err.message : String(err);
          console.error(`[QA FAIL] code=${code} lessonId=${lesson.id} err=${detail}`);
          request.log.warn({ code, detail }, "qa.failed");
          sse.send({ event: "error", data: sseErrorData(code) });
        }
      } finally {
        if (!completed && !isSample && store && owner) await store.remove(owner.id, meta.request_id).catch(() => undefined);
        sse.close();
      }
      return reply;
    },
  );
};
