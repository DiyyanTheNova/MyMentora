// ---- Path: apps/web/src/lib/errors/map-api-error.ts ----
import { normalizeErrorKey } from "../error-keys";
import { ApiClientError } from "./api-client-error";
import { bn } from "../i18n/bn";
import { en, type StringKey } from "../i18n/en";
import type { UiLocale } from "../i18n/LocaleProvider";

export type MappedErrorKind =
  | "offline"
  | "auth"
  | "cold_start"
  | "rate_limited"
  | "quota_exceeded"
  | "file_too_large"
  | "file_invalid"
  | "validation"
  | "not_found"
  | "forbidden"
  | "ai_unavailable"
  | "generic";

export interface MappedApiError {
  kind: MappedErrorKind;
  message: string;
  messageKey: string;
  retryable: boolean;
  retryAfterSeconds?: number;
  autoRetrySeconds?: number;
  showRetrySession?: boolean;
  showSampleLesson?: boolean;
  preservePrompt?: boolean;
}

export interface MapApiErrorOptions {
  online?: boolean | undefined;
  authErrorStatus?: number | null | undefined;
  authErrorCode?: string | null | undefined;
  authErrorMessage?: string | null | undefined;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_m, k: string) =>
    String(Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : ""),
  );
}

function dictText(locale: UiLocale, key: string, vars?: Record<string, string | number>): string {
  const dict = locale === "bn" ? bn : en;
  const table = dict as Readonly<Record<string, string>>;
  const normalized = normalizeErrorKey(key);
  const raw = table[normalized] ?? dict["error.generic"];
  return interpolate(raw, vars);
}

export function mapAuthDiagnostic(
  status: number | null | undefined,
  locale: UiLocale,
  code?: string | null | undefined,
  message?: string | null | undefined,
): MappedApiError {
  const normCode = (code ?? "").toLowerCase();
  const normMsg = (message ?? "").toLowerCase();
  let messageKey: StringKey = status === 422 ? "error.authConfig422" : "error.authConfig401";
  if (normCode === "anonymous_provider_disabled" || normMsg.includes("anonymous sign-ins are disabled")) {
    messageKey = "error.authAnonymousDisabled";
  } else if (normCode === "captcha_failed" || normMsg.includes("captcha")) {
    messageKey = "error.authCaptchaFailed";
  } else if (
    normCode === "unauthorized_unregistered_api_key" ||
    normMsg.includes("unregistered api key") ||
    normMsg.includes("invalid api key")
  ) {
    messageKey = "error.authInvalidKey";
  }
  return {
    kind: "auth",
    messageKey,
    message: dictText(locale, messageKey),
    retryable: true,
    showRetrySession: true,
    showSampleLesson: true,
  };
}

/**
 * Centralized, localized (EN | বাংলা) error mapper for all browser/API edge cases.
 * Covers offline, 401/422 auth, 503/timeout/network Render cold starts, 429 rate-limit/quota,
 * and 413/unsupported/corrupt uploads (preserving the user's prompt).
 */
export function mapApiError(
  err: unknown,
  locale: UiLocale,
  opts: MapApiErrorOptions = {},
): MappedApiError {
  const browserOffline =
    opts.online === false ||
    (opts.online === undefined && typeof navigator !== "undefined" && navigator.onLine === false);

  const keyFromString = typeof err === "string" ? normalizeErrorKey(err) : null;
  const apiErr = err instanceof ApiClientError ? err : null;
  const normalizedKey = apiErr
    ? normalizeErrorKey(apiErr.messageKey)
    : keyFromString;

  // 1. Offline notice takes immediate precedence.
  if (browserOffline || normalizedKey === "error.offline") {
    return {
      kind: "offline",
      messageKey: "error.offline",
      message: dictText(locale, "error.offline"),
      retryable: true,
      showSampleLesson: true,
    };
  }

  // 2. Explicit auth diagnostic state (e.g. anonymous sign-in 401 / 422).
  if (opts.authErrorStatus === 401 || opts.authErrorStatus === 422) {
    return mapAuthDiagnostic(opts.authErrorStatus, locale, opts.authErrorCode, opts.authErrorMessage);
  }

  // 3. HTTP 401 / unauthorized.
  if (apiErr?.status === 401 || apiErr?.code === "unauthorized" || normalizedKey === "error.unauthorized") {
    return {
      kind: "auth",
      messageKey: "error.unauthorized",
      message: dictText(locale, "error.unauthorized"),
      retryable: true,
      showRetrySession: true,
    };
  }

  // 4. Daily quota (429 quota_exceeded) vs temporary rate limit (429 rate_limited).
  if (apiErr?.code === "quota_exceeded" || normalizedKey === "error.quota_exceeded") {
    return {
      kind: "quota_exceeded",
      messageKey: "error.quota_exceeded",
      message: dictText(locale, "error.quota_exceeded"),
      retryable: false,
      showSampleLesson: true,
    };
  }
  if (apiErr?.status === 429 || apiErr?.code === "rate_limited" || normalizedKey === "error.rate_limited") {
    const secs = apiErr?.retryAfterSeconds;
    if (secs !== undefined && secs > 0) {
      return {
        kind: "rate_limited",
        messageKey: "error.rateLimitedWait",
        message: dictText(locale, "error.rateLimitedWait", { seconds: secs }),
        retryable: true,
        retryAfterSeconds: secs,
        autoRetrySeconds: secs,
      };
    }
    return {
      kind: "rate_limited",
      messageKey: "error.rate_limited",
      message: dictText(locale, "error.rate_limited"),
      retryable: true,
    };
  }

  // 5. File size / unsupported / corrupt upload errors — always preserve typed prompt.
  if (
    apiErr?.status === 413 ||
    apiErr?.code === "pdf_too_large" ||
    apiErr?.code === "file_too_large" ||
    normalizedKey === "error.pdf_too_large" ||
    normalizedKey === "error.file_too_large" ||
    normalizedKey === "new.error.tooLarge" ||
    normalizedKey === "new.error.fileTooLarge15"
  ) {
    return {
      kind: "file_too_large",
      messageKey: "error.fileTooLarge",
      message: dictText(locale, "error.fileTooLarge"),
      retryable: false,
      preservePrompt: true,
    };
  }

  if (
    apiErr?.code === "file_unsupported" ||
    normalizedKey === "error.file_unsupported" ||
    normalizedKey === "new.error.notPdf" ||
    normalizedKey === "new.error.unsupportedFile"
  ) {
    return {
      kind: "file_invalid",
      messageKey: "error.fileUnsupported",
      message: dictText(locale, "error.fileUnsupported"),
      retryable: false,
      preservePrompt: true,
    };
  }

  if (
    normalizedKey === "new.error.emptyFile" ||
    apiErr?.code === "pdf_invalid" ||
    apiErr?.code === "pdf_encrypted" ||
    apiErr?.code === "pdf_unsafe" ||
    apiErr?.code === "pdf_too_many_pages" ||
    apiErr?.code === "image_invalid" ||
    apiErr?.code === "file_invalid" ||
    normalizedKey === "error.pdf_invalid" ||
    normalizedKey === "error.pdf_encrypted" ||
    normalizedKey === "error.pdf_unsafe" ||
    normalizedKey === "error.pdf_too_many_pages" ||
    normalizedKey === "error.image_invalid" ||
    normalizedKey === "error.file_invalid"
  ) {
    const specificKey =
      apiErr?.code === "pdf_encrypted" || normalizedKey === "error.pdf_encrypted"
        ? "error.pdf_encrypted"
        : apiErr?.code === "pdf_too_many_pages" || normalizedKey === "error.pdf_too_many_pages"
          ? "error.pdf_too_many_pages"
          : apiErr?.code === "image_invalid" || normalizedKey === "error.image_invalid"
            ? "error.image_invalid"
            : "error.fileCorrupt";
    return {
      kind: "file_invalid",
      messageKey: specificKey,
      message: dictText(locale, specificKey),
      retryable: false,
      preservePrompt: true,
    };
  }

  // 6. 503 / timeout / network drop (Render Free cold start).
  const isTimeout =
    apiErr?.isTimeout === true ||
    (err instanceof DOMException && err.name === "TimeoutError") ||
    (err instanceof Error && /timeout|timed out/i.test(err.message));
  const isFetchDrop = err instanceof TypeError && /fetch|network/i.test(err.message);
  if (
    apiErr?.status === 503 ||
    apiErr?.code === "network" ||
    apiErr?.code === "capacity" ||
    normalizedKey === "error.network" ||
    normalizedKey === "error.capacity" ||
    normalizedKey === "new.error.apiOffline" ||
    isTimeout ||
    isFetchDrop
  ) {
    const retrySeconds = apiErr?.retryAfterSeconds && apiErr.retryAfterSeconds > 0 ? apiErr.retryAfterSeconds : 20;
    return {
      kind: "cold_start",
      messageKey: "error.coldStart",
      message: dictText(locale, "error.coldStart"),
      retryable: true,
      autoRetrySeconds: retrySeconds,
      showSampleLesson: true,
    };
  }

  // 7. Forbidden / Not found / AI unavailable / validation.
  if (apiErr?.status === 403 || apiErr?.code === "forbidden" || normalizedKey === "error.forbidden") {
    return {
      kind: "forbidden",
      messageKey: "error.forbidden",
      message: dictText(locale, "error.forbidden"),
      retryable: false,
    };
  }
  if (apiErr?.status === 404 || apiErr?.code === "not_found" || normalizedKey === "error.not_found") {
    return {
      kind: "not_found",
      messageKey: "error.not_found",
      message: dictText(locale, "error.not_found"),
      retryable: false,
    };
  }
  if (apiErr?.code === "ai_unavailable" || apiErr?.code === "ai_invalid_output" || normalizedKey === "error.ai_unavailable" || normalizedKey === "error.ai_invalid_output") {
    const key = apiErr?.code === "ai_invalid_output" || normalizedKey === "error.ai_invalid_output" ? "error.ai_invalid_output" : "error.ai_unavailable";
    return {
      kind: "ai_unavailable",
      messageKey: key,
      message: dictText(locale, key),
      retryable: true,
      showSampleLesson: true,
    };
  }
  if (normalizedKey && normalizedKey in en) {
    return {
      kind: normalizedKey.startsWith("new.error.") || normalizedKey === "error.validation_failed" ? "validation" : "generic",
      messageKey: normalizedKey,
      message: dictText(locale, normalizedKey),
      retryable: false,
      preservePrompt: normalizedKey.startsWith("new.error."),
    };
  }

  return {
    kind: "generic",
    messageKey: "error.generic",
    message: dictText(locale, "error.generic"),
    retryable: true,
    showSampleLesson: true,
  };
}
