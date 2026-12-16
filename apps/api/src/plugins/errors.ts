// ---- Path: /apps/api/src/plugins/errors.ts ----
import fp from "fastify-plugin";
import { ZodError } from "zod";
import type { ApiError, ErrorCode } from "@tutor/shared";
import { AppError, DEFAULT_STATUS, PUBLIC_MESSAGES } from "../lib/errors";

function prop<T>(e: unknown, key: string): T | undefined {
  return typeof e === "object" && e !== null ? ((e as Record<string, unknown>)[key] as T | undefined) : undefined;
}

/** Maps ANY thrown value to the public error contract. Never leaks stacks, provider text, SQL or paths. */
export function toApiError(err: unknown, requestId: string): { status: number; body: ApiError } {
  const make = (code: ErrorCode, status: number, retryable: boolean, messageKey: string, message?: string) => ({
    status,
    body: {
      error: {
        code,
        message: message ?? PUBLIC_MESSAGES[code],
        message_key: messageKey.slice(0, 64),
        request_id: requestId.slice(0, 64),
        retryable,
      },
    } satisfies ApiError,
  });

  if (err instanceof AppError) return make(err.code, err.status, err.retryable, err.messageKey, err.message);
  if (err instanceof ZodError || Array.isArray(prop(err, "validation"))) {
    return make("validation_failed", 400, false, "err.validation_failed");
  }

  const fstCode = prop<string>(err, "code");
  const status = prop<number>(err, "statusCode");
  if (fstCode === "FST_REQ_FILE_TOO_LARGE") return make("pdf_too_large", 413, false, "err.pdf_too_large");
  if (fstCode === "FST_ERR_CTP_BODY_TOO_LARGE") return make("validation_failed", 413, false, "err.payload_too_large");
  if (status === 429) return make("rate_limited", 429, true, "err.rate_limited");
  if (status === 401) return make("unauthorized", 401, false, "err.unauthorized");
  if (status === 403) return make("forbidden", 403, false, "err.forbidden");
  if (status === 404) return make("not_found", 404, false, "err.not_found");
  if (typeof status === "number" && status >= 400 && status < 500) {
    return make("validation_failed", status, false, "err.validation_failed");
  }
  return make("generation_failed", DEFAULT_STATUS.generation_failed, false, "err.internal");
}

export const errorsPlugin = fp(async (app) => {
  app.addHook("onRequest", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });

  app.setErrorHandler((err, req, reply) => {
    const { status, body } = toApiError(err, req.id);
    if (status >= 500) req.log.error({ err }, "request failed");
    else req.log.info({ code: body.error.code, status }, "request rejected");
    return reply.status(status).send(body);
  });

  app.setNotFoundHandler((req, reply) => {
    const { status, body } = toApiError(new AppError("not_found"), req.id);
    return reply.status(status).send(body);
  });
});
