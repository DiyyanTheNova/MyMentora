// ---- Path: apps/web/src/lib/sse-client.ts ----
// D13: SSE over fetch + ReadableStream (not EventSource) so Authorization + POST bodies work.
import { resolveSampleMode, SseEventSchema, UuidSchema, type SseEvent } from "@tutor/shared";
import { ApiClientError, authedFetch, buildQaRequest } from "./api-client";
import { getActiveByokBodyFields } from "./byok-store";
import { createFrameParser } from "./sse-frames";

export { createFrameParser } from "./sse-frames";

export type StreamRequest = {
  path: string;
  method?: "GET" | "POST";
  body?: BodyInit;
  headers?: Record<string, string>;
  lastEventId?: string;
  optionalAuth?: boolean;
};

/** Reads one SSE response to completion; every frame is Zod-gated against SseEventSchema. */
export async function readSse(
  req: StreamRequest,
  onEvent: (e: SseEvent, id: string | undefined) => void,
  signal: AbortSignal,
): Promise<void> {
  const headers: Record<string, string> = { Accept: "text/event-stream", ...req.headers };
  if (req.lastEventId !== undefined) headers["Last-Event-ID"] = req.lastEventId;

  const res = await authedFetch(
    req.path,
    {
      method: req.method ?? "GET",
      headers,
      signal,
      ...(req.body !== undefined ? { body: req.body } : {}),
    },
    req.optionalAuth ? { optionalAuth: true } : undefined,
  );
  if (!res.body) throw new ApiClientError("unknown", "error.generic", true, res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createFrameParser((f) => {
    let json: unknown;
    try {
      json = JSON.parse(f.data);
    } catch {
      return;
    }
    const parsed = SseEventSchema.safeParse({ event: f.event, data: json });
    if (parsed.success) onEvent(parsed.data, f.id);
  });

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parser.push(decoder.decode(value, { stream: true }));
  }
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });

const MAX_SILENT_ATTEMPTS = 8;

/** Lesson stream with Last-Event-ID reconnect + backoff. Returns a cancel function. */
export function connectLessonStream(opts: {
  lessonId: string;
  onEvent: (e: SseEvent) => void;
  onFatal: (messageKey: string) => void;
  onReconnecting?: () => void;
}): () => void {
  const ctl = new AbortController();
  let lastId: string | undefined;
  let finished = false;
  let fatal = false;
  let attempts = 0;

  void (async () => {
    while (!ctl.signal.aborted && !finished && !fatal) {
      try {
        await readSse(
          { path: `/v1/lessons/${opts.lessonId}/stream`, ...(lastId !== undefined ? { lastEventId: lastId } : {}) },
          (e, id) => {
            attempts = 0;
            if (id !== undefined) lastId = id;
            if (e.event === "lesson.done") finished = true;
            if (e.event === "error" && !e.data.retryable) fatal = true;
            opts.onEvent(e);
          },
          ctl.signal,
        );
      } catch (err) {
        if (ctl.signal.aborted) return;
        if (err instanceof ApiClientError && !err.retryable) {
          opts.onFatal(err.messageKey);
          return;
        }
      }
      if (finished || fatal || ctl.signal.aborted) return;
      attempts += 1;
      if (attempts > MAX_SILENT_ATTEMPTS) {
        opts.onFatal("error.network");
        return;
      }
      opts.onReconnecting?.();
      await sleep(Math.min(8000, 400 * 2 ** attempts), ctl.signal);
    }
  })();

  return () => ctl.abort();
}

/** POST /v1/qa → SSE (qa.accepted · qa.step × n · qa.done). Single shot: the machine owns retries (R-19). */
export function streamQa(
  rawMeta: unknown,
  snapshot: Blob | null,
  onEvent: (e: SseEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const byok = getActiveByokBodyFields();
  const hasByok = Boolean(byok.byokProvider && byok.byokModel && byok.byokApiKey);
  const { body, headers } = buildQaRequest(rawMeta, snapshot);

  let finalBody: BodyInit = body;
  if (hasByok) {
    if (body instanceof FormData) {
      const metaStr = body.get("meta");
      if (typeof metaStr === "string") {
        body.set("meta", JSON.stringify({ ...(JSON.parse(metaStr) as Record<string, unknown>), ...byok }));
      }
      finalBody = body;
    } else if (typeof body === "string") {
      finalBody = JSON.stringify({ ...(JSON.parse(body) as Record<string, unknown>), ...byok });
    }
  }

  const lessonId =
    typeof rawMeta === "object" && rawMeta !== null && typeof (rawMeta as { lesson_id?: unknown }).lesson_id === "string"
      ? (rawMeta as { lesson_id: string }).lesson_id
      : "";
  const isPublicDemo =
    lessonId.length > 0 &&
    !UuidSchema.safeParse(lessonId).success &&
    resolveSampleMode(lessonId) !== null;

  return readSse(
    { path: "/v1/qa", method: "POST", body: finalBody, headers, optionalAuth: isPublicDemo },
    (e) => onEvent(e),
    signal,
  );
}
