// ---- Path: apps/web/src/lib/api-client.ts ----
import {
  ApiErrorSchema,
  CapabilitiesResponseSchema,
  CreateLessonResponseSchema,
  ExtendLessonResponseSchema,
  LessonDetailResponseSchema,
  QaRequestMetaSchema,
  SttResponseSchema,
  type CapabilitiesResponse,
  type CreateLessonFields,
  type CreateLessonResponse,
  type ErrorCode,
  type ExtendLessonRequest,
  type ExtendLessonResponse,
  type LessonDetailResponse,
  type SttMetaSchema,
  type TtsRequest,
} from "@tutor/shared";
import type { z } from "zod";
import { getAccessToken } from "./auth-token";
import { env } from "./env";
import { normalizeErrorKey } from "./error-keys";

export class ApiClientError extends Error {
  readonly code: ErrorCode | "network" | "unknown";
  readonly messageKey: string;
  readonly retryable: boolean;
  readonly status: number | undefined;
  constructor(code: ErrorCode | "network" | "unknown", messageKey: string, retryable: boolean, status: number | undefined) {
    super(code);
    this.code = code;
    this.messageKey = messageKey;
    this.retryable = retryable;
    this.status = status;
  }
}

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";

export { normalizeErrorKey };

export function errorKeyFor(e: unknown): string {
  return e instanceof ApiClientError ? normalizeErrorKey(e.messageKey) : "error.generic";
}

async function toApiError(res: Response): Promise<ApiClientError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await res.json());
    if (parsed.success) {
      const e = parsed.data.error;
      return new ApiClientError(e.code, normalizeErrorKey(e.message_key), e.retryable, res.status);
    }
  } catch {
    /* non-JSON body */
  }
  const retryable = res.status >= 500 || res.status === 429;
  const code: ErrorCode | "unknown" =
    res.status === 401 ? "unauthorized"
    : res.status === 403 ? "forbidden"
    : res.status === 404 ? "not_found"
    : res.status === 429 ? "rate_limited"
    : "unknown";
  return new ApiClientError(code, code === "unknown" ? "error.generic" : `error.${code}`, retryable, res.status);
}

/** Direct browser → API call with a Bearer token (D13). Never proxied through Vercel/Netlify functions. */
export async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token !== null) headers.set("Authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${env.NEXT_PUBLIC_API_URL}${path}`, { ...init, headers, credentials: "omit" });
  } catch (e) {
    if (isAbort(e)) throw e;
    throw new ApiClientError("network", "error.network", true, undefined);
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

export async function createLesson(
  fields: CreateLessonFields,
  pdf: File | null,
  signal?: AbortSignal,
): Promise<CreateLessonResponse> {
  if (pdf) {
    const fd = new FormData();
    fd.set("mode", fields.mode);
    fd.set("language", fields.language);
    fd.set("illustrations", String(fields.illustrations));
    if (fields.target_slides !== undefined) fd.set("target_slides", String(fields.target_slides));
    if (fields.prompt) fd.set("prompt", fields.prompt);
    fd.set("pdf", pdf, pdf.name);
    const res = await authedFetch("/v1/lessons", { method: "POST", body: fd, ...withSignal(signal) });
    return CreateLessonResponseSchema.parse(await res.json());
  }
  const res = await authedFetch("/v1/lessons", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
    ...withSignal(signal),
  });
  return CreateLessonResponseSchema.parse(await res.json());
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
  slug: "topic_explainer" | "socratic_helper" | "exam_prep",
  language: "en" | "bn" = "en",
  signal?: AbortSignal,
): Promise<CreateLessonResponse> {
  const res = await authedFetch(
    `/v1/demo/${slug}?language=${encodeURIComponent(language)}`,
    { method: "POST", ...withSignal(signal) },
  );
  return CreateLessonResponseSchema.parse(await res.json());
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
