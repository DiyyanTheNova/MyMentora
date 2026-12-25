// ---- Path: apps/web/src/lib/api-client.ts ----
import {
  ApiErrorSchema,
  CapabilitiesResponseSchema,
  CreateLessonResponseSchema,
  DemoLessonResponseSchema,
  ExtendLessonResponseSchema,
  LessonDetailResponseSchema,
  ProviderTestResponseSchema,
  QaRequestMetaSchema,
  SttResponseSchema,
  type CapabilitiesResponse,
  type CreateLessonFields,
  type CreateLessonResponse,
  type DemoLessonResponse,
  type DemoSlug,
  type ErrorCode,
  type ExtendLessonRequest,
  type ExtendLessonResponse,
  type LessonDetailResponse,
  type ProviderTestRequest,
  type ProviderTestResponse,
  type SttMetaSchema,
  type TtsRequest,
} from "@tutor/shared";
import type { z } from "zod";
import { getAccessToken, refreshOrRenewSession } from "./auth-token";
import { getActiveByokBodyFields } from "./byok-store";
import { env } from "./env";
import { normalizeErrorKey } from "./error-keys";
import { ApiClientError, parseRetryAfterSeconds } from "./errors/api-client-error";

export { ApiClientError, parseRetryAfterSeconds };

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";
const isTimeoutError = (e: unknown): boolean =>
  (e instanceof DOMException && e.name === "TimeoutError") ||
  (e instanceof Error && /timeout|timed out/i.test(e.message));

export { normalizeErrorKey };

export function errorKeyFor(e: unknown): string {
  return e instanceof ApiClientError ? normalizeErrorKey(e.messageKey) : "error.generic";
}

async function toApiError(res: Response): Promise<ApiClientError> {
  const retryAfterSeconds = parseRetryAfterSeconds(res.headers.get("Retry-After"));
  try {
    const parsed = ApiErrorSchema.safeParse(await res.json());
    if (parsed.success) {
      const e = parsed.data.error;
      return new ApiClientError(e.code, normalizeErrorKey(e.message_key), e.retryable, res.status, {
        retryAfterSeconds,
      });
    }
  } catch {
    /* non-JSON body */
  }
  const retryable = res.status >= 500 || res.status === 429;
  const code: ErrorCode | "unknown" =
    res.status === 401 ? "unauthorized"
    : res.status === 403 ? "forbidden"
    : res.status === 404 ? "not_found"
    : res.status === 413 ? "pdf_too_large"
    : res.status === 429 ? "rate_limited"
    : res.status === 503 ? "capacity"
    : "unknown";
  return new ApiClientError(code, code === "unknown" ? "error.generic" : `error.${code}`, retryable, res.status, {
    retryAfterSeconds,
  });
}

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Direct browser → API call with a Bearer token (D13). Never proxied through Vercel/Netlify functions. */
export async function authedFetch(
  path: string,
  init: RequestInit = {},
  opts: { optionalAuth?: boolean } = {},
): Promise<Response> {
  if (isBrowserOffline()) {
    throw new ApiClientError("network", "error.offline", true, undefined);
  }

  let token = await getAccessToken();
  if (token === null && !opts.optionalAuth) {
    // Do not send unauthenticated /v1/* requests that trigger avoidable 401 console spam.
    throw new ApiClientError("unauthorized", "error.unauthorized", false, 401);
  }

  const doFetch = async (bearer: string | null): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (bearer) {
      headers.set("Authorization", `Bearer ${bearer}`);
    }
    try {
      return await fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, { ...init, headers, credentials: "omit" });
    } catch (e) {
      if (isAbort(e)) throw e;
      if (isBrowserOffline()) {
        throw new ApiClientError("network", "error.offline", true, undefined);
      }
      throw new ApiClientError("network", "error.network", true, undefined, {
        isTimeout: isTimeoutError(e),
      });
    }
  };

  let res = await doFetch(token);

  // On 401, attempt exactly one silent session refresh / renewal and retry once.
  if (res.status === 401 && !init.signal?.aborted) {
    const renewed = await refreshOrRenewSession();
    const nextToken = renewed.session?.access_token ?? null;
    if (nextToken) {
      token = nextToken;
      res = await doFetch(token);
    }
  }

  if (!res.ok) throw await toApiError(res);
  return res;
}

const withSignal = (signal?: AbortSignal): RequestInit => (signal ? { signal } : {});

export async function getLesson(id: string, signal?: AbortSignal): Promise<LessonDetailResponse> {
  const res = await authedFetch(`/v1/lessons/${id}`, withSignal(signal));
  return LessonDetailResponseSchema.parse(await res.json());
}

export async function retryLesson(id: string, signal?: AbortSignal): Promise<LessonDetailResponse> {
  const res = await authedFetch(`/v1/lessons/${id}/retry`, { method: "POST", ...withSignal(signal) });
  return LessonDetailResponseSchema.parse(await res.json());
}

export async function deleteLesson(id: string, signal?: AbortSignal): Promise<{ deleted: true }> {
  const res = await authedFetch(`/v1/lessons/${id}`, { method: "DELETE", ...withSignal(signal) });
  return (await res.json()) as { deleted: true };
}

/** Authenticated PNG → blob: URL (D18). Caller must revoke it. */
export async function fetchPageBlobUrl(lessonId: string, page: number, signal?: AbortSignal): Promise<string> {
  const res = await authedFetch(`/v1/lessons/${lessonId}/pages/${page}`, withSignal(signal));
  return URL.createObjectURL(await res.blob());
}

export async function postStt(
  audio: Blob,
  meta: z.infer<typeof SttMetaSchema>,
  signal?: AbortSignal,
): Promise<z.infer<typeof SttResponseSchema>> {
  const fd = new FormData();
  fd.set("meta", JSON.stringify(meta));
  fd.set("audio", audio, audio.type.includes("mp4") ? "speech.mp4" : "speech.webm");
  const res = await authedFetch("/v1/stt", { method: "POST", body: fd, ...withSignal(signal) });
  return SttResponseSchema.parse(await res.json());
}

/** D19: the server resolves the text from `ref`; the client never sends text-to-speak. */
export async function fetchTts(req: TtsRequest, signal?: AbortSignal): Promise<{ blob: Blob; durationMs: number | null }> {
  const res = await authedFetch("/v1/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    ...withSignal(signal),
  });
  const d = Number(res.headers.get("X-Audio-Duration-Ms"));
  return { blob: await res.blob(), durationMs: Number.isFinite(d) && d > 0 ? d : null };
}

/** Validates the meta with the shared schema, then builds JSON (text/voice) or multipart (circle) — D12/D22. */
export function buildQaRequest(rawMeta: unknown, snapshot: Blob | null): { body: BodyInit; headers: Record<string, string> } {
  const meta = QaRequestMetaSchema.parse(rawMeta);
  if (meta.kind === "circle") {
    if (!snapshot) throw new ApiClientError("validation_failed", "error.validation_failed", false, undefined);
    const fd = new FormData();
    fd.set("meta", JSON.stringify(meta));
    fd.set("snapshot", snapshot, "board.png");
    return { body: fd, headers: {} };
  }
  return { body: JSON.stringify(meta), headers: { "Content-Type": "application/json" } };
}

/** Client-side <= 1024px WebP compression for homework photos before upload. */
export async function compressImageToWebp(file: File, maxDim = 1024): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const width = Math.max(1, Math.round(bmp.width * scale));
    const height = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas_unavailable");
    ctx.drawImage(bmp, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("webp_encode_failed"))),
        "image/webp",
        0.82,
      );
    });
  } finally {
    bmp.close();
  }
}

export type CreateLessonStage = "uploading" | "reading" | "preparing";

function uploadLessonWithXhr(
  fd: FormData,
  token: string,
  signal: AbortSignal | undefined,
  onProgress?: (stage: CreateLessonStage, percent: number) => void,
): Promise<{ status: number; text: string; retryAfter: string | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${env.NEXT_PUBLIC_API_URL}/v1/lessons`, true);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.withCredentials = false;

    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress?.("uploading", Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      } else {
        onProgress?.("uploading", 40);
      }
    };
    xhr.upload.onload = () => {
      onProgress?.("reading", 100);
    };
    xhr.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve({
        status: xhr.status,
        text: xhr.responseText ?? "",
        retryAfter: xhr.getResponseHeader("Retry-After"),
      });
    };
    xhr.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      if (isBrowserOffline()) {
        reject(new ApiClientError("network", "error.offline", true, undefined));
      } else {
        reject(new ApiClientError("network", "error.network", true, undefined));
      }
    };
    xhr.onabort = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };

    onProgress?.("uploading", 0);
    xhr.send(fd);
  });
}

function parseXhrError(res: { status: number; text: string; retryAfter: string | null }): ApiClientError {
  const retryAfterSeconds = parseRetryAfterSeconds(res.retryAfter);
  try {
    const parsed = ApiErrorSchema.safeParse(JSON.parse(res.text));
    if (parsed.success) {
      const e = parsed.data.error;
      return new ApiClientError(e.code, normalizeErrorKey(e.message_key), e.retryable, res.status, {
        retryAfterSeconds,
      });
    }
  } catch {
    /* non-JSON body */
  }
  const retryable = res.status >= 500 || res.status === 429;
  const code: ErrorCode | "unknown" =
    res.status === 401 ? "unauthorized"
    : res.status === 403 ? "forbidden"
    : res.status === 404 ? "not_found"
    : res.status === 413 ? "file_too_large"
    : res.status === 429 ? "rate_limited"
    : res.status === 503 ? "capacity"
    : "unknown";
  return new ApiClientError(code, code === "unknown" ? "error.generic" : `error.${code}`, retryable, res.status, {
    retryAfterSeconds,
  });
}

export async function createLesson(
  fields: CreateLessonFields,
  file: File | null,
  signal?: AbortSignal,
  onProgress?: (stage: CreateLessonStage, percent: number) => void,
): Promise<CreateLessonResponse> {
  // Fast zero-RAM path: when the browser already extracted study text via IndexedDB/pdfjs, send JSON directly.
  if (fields.extracted_document && !file) {
    onProgress?.("preparing", 65);
    const byok = getActiveByokBodyFields();
    const res = await authedFetch("/v1/lessons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, ...byok }),
      ...withSignal(signal),
    });
    onProgress?.("preparing", 100);
    return CreateLessonResponseSchema.parse(await res.json());
  }

  if (file) {
    const fd = new FormData();
    fd.set("mode", fields.mode);
    fd.set("language", fields.language);
    fd.set("illustrations", String(fields.illustrations));
    if (fields.target_slides !== undefined) fd.set("target_slides", String(fields.target_slides));
    if (fields.prompt) fd.set("prompt", fields.prompt);
    const byok = getActiveByokBodyFields();
    if (byok.byokProvider && byok.byokModel && byok.byokApiKey) {
      fd.set("byokProvider", byok.byokProvider);
      fd.set("byokModel", byok.byokModel);
      fd.set("byokApiKey", byok.byokApiKey);
    }
    fd.set("file", file, file.name);

    if (onProgress && typeof XMLHttpRequest !== "undefined") {
      if (isBrowserOffline()) {
        throw new ApiClientError("network", "error.offline", true, undefined);
      }
      let token = await getAccessToken();
      if (token === null) {
        throw new ApiClientError("unauthorized", "error.unauthorized", false, 401);
      }
      let res = await uploadLessonWithXhr(fd, token, signal, onProgress);
      if (res.status === 401 && !signal?.aborted) {
        const renewed = await refreshOrRenewSession();
        const nextToken = renewed.session?.access_token ?? null;
        if (nextToken) {
          token = nextToken;
          res = await uploadLessonWithXhr(fd, token, signal, onProgress);
        }
      }
      if (res.status < 200 || res.status >= 300) {
        throw parseXhrError(res);
      }
      onProgress("preparing", 100);
      return CreateLessonResponseSchema.parse(JSON.parse(res.text));
    }

    onProgress?.("uploading", 50);
    const res = await authedFetch("/v1/lessons", {
      method: "POST",
      body: fd,
      ...withSignal(signal),
    });
    onProgress?.("preparing", 100);
    return CreateLessonResponseSchema.parse(await res.json());
  }

  onProgress?.("preparing", 50);
  const byok = getActiveByokBodyFields();
  const res = await authedFetch("/v1/lessons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...fields, ...byok }),
    ...withSignal(signal),
  });
  onProgress?.("preparing", 100);
  return CreateLessonResponseSchema.parse(await res.json());
}

/** Tests a BYOK API key with a 1-token HTTPS ping via POST /v1/providers/test. */
export async function testProviderConnection(
  req: ProviderTestRequest,
  signal?: AbortSignal,
): Promise<ProviderTestResponse> {
  const res = await authedFetch("/v1/providers/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
    ...withSignal(signal),
  });
  return ProviderTestResponseSchema.parse(await res.json());
}

export async function extendLesson(
  id: string,
  body: ExtendLessonRequest = { count: 2 },
  signal?: AbortSignal,
): Promise<ExtendLessonResponse> {
  const res = await authedFetch(`/v1/lessons/${id}/extend`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...withSignal(signal),
  });
  return ExtendLessonResponseSchema.parse(await res.json());
}

export async function startDemo(
  slug: "topic_explainer" | "socratic_helper" | "exam_prep" | DemoSlug,
  language: "en" | "bn" = "en",
  signal?: AbortSignal,
): Promise<DemoLessonResponse> {
  const res = await authedFetch(
    `/v1/demo/${slug}?language=${encodeURIComponent(language)}`,
    { method: "POST", ...withSignal(signal) },
    { optionalAuth: true },
  );
  return DemoLessonResponseSchema.parse(await res.json());
}

export async function getCapabilities(signal?: AbortSignal): Promise<CapabilitiesResponse> {
  const res = await authedFetch("/v1/live-voice/status", withSignal(signal));
  return CapabilitiesResponseSchema.parse(await res.json());
}

export async function startLiveVoiceSession(
  body: { lesson_id?: string; language: "en" | "bn" | "banglish"; translate_to?: "en" | "bn" },
  signal?: AbortSignal,
): Promise<{ session_id: string; model: string; language: string; translate_to?: string; transport: string }> {
  const res = await authedFetch("/v1/live-voice/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...withSignal(signal),
  });
  return (await res.json()) as {
    session_id: string;
    model: string;
    language: string;
    translate_to?: string;
    transport: string;
  };
}
