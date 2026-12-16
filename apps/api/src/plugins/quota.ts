// ---- Path: /apps/api/src/plugins/quota.ts ----
import fp from "fastify-plugin";
import { z } from "zod";
import { DAILY_QUOTAS } from "@tutor/shared";
import { AppError } from "../lib/errors";
import type { Owner } from "./auth";

export type QuotaKey = "lessons" | "qa" | "ocr_pages" | "tts_chars" | "stt_seconds";
export type QuotaDelta = Partial<Record<QuotaKey, number>>;

declare module "fastify" {
  interface FastifyInstance {
    /** bump_usage() then compare to DAILY_QUOTAS. Throws quota_exceeded (429) or capacity (503, fail-closed). */
    enforceQuota: (owner: Owner, delta: QuotaDelta) => Promise<void>;
  }
}

const UsageRowSchema = z.object({
  lessons: z.number().int(),
  qa: z.number().int(),
  ocr_pages: z.number().int(),
  tts_chars: z.number().int(),
  stt_seconds: z.number().int(),
});

export const quotaPlugin = fp(async (app) => {
  app.decorate("enforceQuota", async (owner: Owner, delta: QuotaDelta) => {
    const bump = (k: QuotaKey) => Math.max(0, Math.trunc(delta[k] ?? 0));
    const { data, error } = await app.supabaseAdmin.rpc("bump_usage", {
      p_owner: owner.id,
      p_lessons: bump("lessons"),
      p_qa: bump("qa"),
      p_ocr_pages: bump("ocr_pages"),
      p_tts_chars: bump("tts_chars"),
      p_stt_seconds: bump("stt_seconds"),
    });
    const row = UsageRowSchema.safeParse(Array.isArray(data) ? data[0] : data);
    // Fail CLOSED: never serve un-metered AI calls if the counter is unavailable.
    if (error || !row.success) {
      app.log.error(
        {
          err: error ? { code: error.code, message: error.message } : undefined,
          parseOk: row.success,
          ownerId: owner.id,
        },
        "quota.bump_usage_failed",
      );
      throw new AppError("capacity", { message: "Usage metering unavailable." });
    }

    const limits = DAILY_QUOTAS[owner.isAnonymous ? "guest" : "user"];
    for (const key of Object.keys(delta) as QuotaKey[]) {
      if (bump(key) > 0 && row.data[key] > limits[key]) throw new AppError("quota_exceeded");
    }
  });
});
