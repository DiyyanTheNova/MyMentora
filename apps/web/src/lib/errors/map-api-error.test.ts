// ---- Path: apps/web/src/lib/errors/map-api-error.test.ts ----
import { describe, expect, it } from "vitest";
import { normalizeErrorKey } from "../error-keys";
import { ApiClientError, parseRetryAfterSeconds } from "./api-client-error";
import { mapApiError } from "./map-api-error";

describe("mapApiError (EN & বাংলা)", () => {
  it("normalizes err.* and errors.* keys to error.*", () => {
    expect(normalizeErrorKey("err.pdf_too_large")).toBe("error.pdf_too_large");
    expect(normalizeErrorKey("errors.rate_limited")).toBe("error.rate_limited");
    expect(normalizeErrorKey("error.unauthorized")).toBe("error.unauthorized");
  });

  it("parses Retry-After numeric seconds and HTTP-date headers", () => {
    expect(parseRetryAfterSeconds("12")).toBe(12);
    expect(parseRetryAfterSeconds("  0 ")).toBe(0);
    const future = new Date(1_700_000_015_000).toUTCString();
    expect(parseRetryAfterSeconds(future, 1_700_000_000_000)).toBe(15);
    expect(parseRetryAfterSeconds("invalid")).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
  });

  it("maps offline state immediately in EN and BN", () => {
    const enRes = mapApiError(new ApiClientError("network", "error.network", true, undefined), "en", { online: false });
    const bnRes = mapApiError(new ApiClientError("network", "error.network", true, undefined), "bn", { online: false });

    expect(enRes.kind).toBe("offline");
    expect(enRes.message).toMatch(/offline/i);
    expect(enRes.showSampleLesson).toBe(true);

    expect(bnRes.kind).toBe("offline");
    expect(bnRes.message).toContain("অফলাইন");
    expect(bnRes.showSampleLesson).toBe(true);
  });

  it("maps 401 unauthorized and exposes Retry Session action in EN and BN", () => {
    const err = new ApiClientError("unauthorized", "error.unauthorized", false, 401);
    const enRes = mapApiError(err, "en", { online: true });
    const bnRes = mapApiError(err, "bn", { online: true });

    expect(enRes.kind).toBe("auth");
    expect(enRes.showRetrySession).toBe(true);
    expect(enRes.message).toMatch(/session|reload/i);

    expect(bnRes.kind).toBe("auth");
    expect(bnRes.showRetrySession).toBe(true);
    expect(bnRes.message).toContain("সেশন");
  });

  it("maps anonymous sign-in 401 and 422 diagnostic states in EN and BN", () => {
    const diag401En = mapApiError(null, "en", { online: true, authErrorStatus: 401 });
    const diag422En = mapApiError(null, "en", { online: true, authErrorStatus: 422 });
    const diag422Bn = mapApiError(null, "bn", { online: true, authErrorStatus: 422 });

    expect(diag401En.kind).toBe("auth");
    expect(diag401En.message).toContain("401");
    expect(diag401En.showRetrySession).toBe(true);

    expect(diag422En.kind).toBe("auth");
    expect(diag422En.message).toContain("422");
    expect(diag422En.showRetrySession).toBe(true);

    expect(diag422Bn.kind).toBe("auth");
    expect(diag422Bn.message).toContain("৪২২");
  });

  it("maps 503, timeout, and network drop to Render cold start with countdown in EN and BN", () => {
    const err503 = new ApiClientError("capacity", "error.capacity", true, 503);
    const errTimeout = new ApiClientError("network", "error.network", true, undefined, { isTimeout: true });

    for (const err of [err503, errTimeout, new TypeError("Failed to fetch")]) {
      const enRes = mapApiError(err, "en", { online: true });
      const bnRes = mapApiError(err, "bn", { online: true });
      expect(enRes.kind).toBe("cold_start");
      expect(enRes.message).toContain("Waking up the AI server");
      expect(enRes.autoRetrySeconds).toBe(20);
      expect(enRes.showSampleLesson).toBe(true);

      expect(bnRes.kind).toBe("cold_start");
      expect(bnRes.message).toContain("এআই সার্ভার");
      expect(bnRes.autoRetrySeconds).toBe(20);
      expect(bnRes.showSampleLesson).toBe(true);
    }
  });

  it("maps 429 rate limit honoring Retry-After and daily quota in EN and BN", () => {
    const rateWithHeader = new ApiClientError("rate_limited", "error.rate_limited", true, 429, {
      retryAfterSeconds: 18,
    });
    const enWait = mapApiError(rateWithHeader, "en", { online: true });
    const bnWait = mapApiError(rateWithHeader, "bn", { online: true });
    expect(enWait.kind).toBe("rate_limited");
    expect(enWait.retryAfterSeconds).toBe(18);
    expect(enWait.message).toContain("18s");
    expect(bnWait.message).toContain("18");

    const quota = new ApiClientError("quota_exceeded", "error.quota_exceeded", false, 429);
    expect(mapApiError(quota, "en", { online: true }).kind).toBe("quota_exceeded");
    expect(mapApiError(quota, "bn", { online: true }).kind).toBe("quota_exceeded");
  });

  it("maps 413 and unsupported/corrupt files while preserving the prompt in EN and BN", () => {
    const tooLarge = new ApiClientError("pdf_too_large", "err.pdf_too_large", false, 413);
    const enLarge = mapApiError(tooLarge, "en", { online: true });
    const bnLarge = mapApiError(tooLarge, "bn", { online: true });
    expect(enLarge.kind).toBe("file_too_large");
    expect(enLarge.preservePrompt).toBe(true);
    expect(enLarge.message).toMatch(/10 MB.*PDF/i);
    expect(bnLarge.kind).toBe("file_too_large");
    expect(bnLarge.preservePrompt).toBe(true);

    const badType = mapApiError("new.error.notPdf", "en", { online: true });
    expect(badType.kind).toBe("file_invalid");
    expect(badType.preservePrompt).toBe(true);
    expect(badType.message).toMatch(/PDF, DOCX, PPTX, TXT, JPG, PNG, or WebP/);

    const corrupt = mapApiError(new ApiClientError("pdf_invalid", "err.pdf_invalid", false, 422), "bn", { online: true });
    expect(corrupt.kind).toBe("file_invalid");
    expect(corrupt.preservePrompt).toBe(true);
    expect(corrupt.message).toContain("PDF");

    const encrypted = mapApiError(new ApiClientError("pdf_encrypted", "err.pdf_encrypted", false, 422), "en", { online: true });
    expect(encrypted.kind).toBe("file_invalid");
    expect(encrypted.message).toMatch(/password/i);

    const badImage = mapApiError(new ApiClientError("image_invalid", "err.image_invalid", false, 422), "en", { online: true });
    expect(badImage.kind).toBe("file_invalid");
    expect(badImage.message).toMatch(/PNG, JPG, or WebP/);
  });

  it("falls back gracefully on unknown errors in EN and BN", () => {
    const enRes = mapApiError(new Error("mystery"), "en", { online: true });
    const bnRes = mapApiError(new Error("mystery"), "bn", { online: true });
    expect(enRes.kind).toBe("generic");
    expect(enRes.message.length).toBeGreaterThan(0);
    expect(bnRes.kind).toBe("generic");
    expect(bnRes.message.length).toBeGreaterThan(0);
  });
});
