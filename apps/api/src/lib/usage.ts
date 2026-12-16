// ---- Path: /apps/api/src/lib/usage.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { DAILY_QUOTAS } from "@tutor/shared";

export type UsageCounter = "qa" | "stt_seconds" | "tts_chars";
export type ChargeResult = "ok" | "exceeded" | "unavailable";

const PARAM: Record<UsageCounter, string> = {
  qa: "p_qa",
  stt_seconds: "p_stt_seconds",
  tts_chars: "p_tts_chars",
};

/**
 * S-24: bump-then-check against DAILY_QUOTAS via the atomic bump_usage() RPC (service role only).
 * Fails CLOSED: if the counter cannot be updated the caller must answer 503, never serve unmetered.
 */
export async function chargeUsage(
  admin: SupabaseClient,
  owner: { id: string; isAnonymous: boolean },
  counter: UsageCounter,
  amount: number,
  log?: { error: (obj: Record<string, unknown>, msg: string) => void },
): Promise<ChargeResult> {
  const { data, error } = await admin.rpc("bump_usage", {
    p_owner: owner.id,
    [PARAM[counter]]: Math.max(0, Math.ceil(amount)),
  });
  if (error) {
    log?.error({ err: { code: error.code, message: error.message }, counter, ownerId: owner.id }, "usage.bump_failed");
    return "unavailable";
  }
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  const used = Number(row?.[counter]);
  if (!Number.isFinite(used)) {
    log?.error({ counter, ownerId: owner.id, hasData: Boolean(data) }, "usage.bump_invalid_row");
    return "unavailable";
  }
  const limit = DAILY_QUOTAS[owner.isAnonymous ? "guest" : "user"][counter];
  return used > limit ? "exceeded" : "ok";
}
