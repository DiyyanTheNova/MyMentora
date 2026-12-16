// ---- Path: /apps/api/src/services/illustrations/illustrate.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import type { Env } from "../../config/env";
import { sha256Hex } from "../../lib/hash";

export const ILLUSTRATION_BUCKET = "lesson-pdfs";

export interface IllustrateArgs {
  lessonId: string;
  prompt: string;
  width?: number;
  height?: number;
  signal?: AbortSignal;
}

export interface IllustrateResult {
  storagePath: string;
  webp: Buffer;
  model: string;
  cached: boolean;
}

export interface IllustrateDeps {
  env: Pick<
    Env,
    | "CLOUDFLARE_ACCOUNT_ID"
    | "CLOUDFLARE_API_TOKEN"
    | "CLOUDFLARE_IMAGE_MODEL"
    | "CLOUDFLARE_IMAGE_FALLBACK_MODEL"
    | "CF_ACCOUNT_ID"
    | "CF_API_TOKEN"
    | "CF_IMAGE_MODEL"
    | "ILLUSTRATIONS_ENABLED"
  >;
  admin?: SupabaseClient;
  fetchImpl?: typeof fetch;
}

function resolveCfConfig(env: IllustrateDeps["env"]): {
  accountId: string;
  apiToken: string;
  primaryModel: string;
  fallbackModel?: string;
} | null {
  if (!env.ILLUSTRATIONS_ENABLED) return null;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID ?? env.CF_ACCOUNT_ID;
  const apiToken = env.CLOUDFLARE_API_TOKEN ?? env.CF_API_TOKEN;
  const primaryModel = env.CLOUDFLARE_IMAGE_MODEL ?? env.CF_IMAGE_MODEL;
  if (!accountId || !apiToken || !primaryModel) return null;
  return {
    accountId,
    apiToken,
    primaryModel,
    ...(env.CLOUDFLARE_IMAGE_FALLBACK_MODEL ? { fallbackModel: env.CLOUDFLARE_IMAGE_FALLBACK_MODEL } : {}),
  };
}

async function runCloudflareModel(
  fetchImpl: typeof fetch,
  accountId: string,
  apiToken: string,
  model: string,
  prompt: string,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const form = new FormData();
  form.set("prompt", prompt);
  form.set("width", String(width));
  form.set("height", String(height));

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
    body: form,
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    throw new Error(`cf_ai_http_${res.status}`);
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const json = (await res.json()) as { result?: { image?: string } };
    const b64 = json.result?.image;
    if (!b64) throw new Error("cf_ai_empty_image");
    return Buffer.from(b64, "base64");
  }

  return Buffer.from(await res.arrayBuffer());
}

/**
 * Generates an educational illustration via Cloudflare Workers AI (configured primary -> optional fallback model),
 * converts it to WebP via sharp, and caches in Supabase Storage by prompt SHA-256 hash.
 * Degrades cleanly (returns null) when disabled or unconfigured.
 */
export async function generateIllustration(
  deps: IllustrateDeps,
  args: IllustrateArgs,
): Promise<IllustrateResult | null> {
  const cfg = resolveCfConfig(deps.env);
  if (!cfg) return null;

  const width = args.width ?? 768;
  const height = args.height ?? 512;
  const hash = sha256Hex(`${args.prompt}|${width}x${height}`);
  const storagePath = `illustrations/${args.lessonId}/${hash}.webp`;

  if (deps.admin) {
    const existing = await deps.admin.storage.from(ILLUSTRATION_BUCKET).download(storagePath);
    if (!existing.error && existing.data) {
      const buf = Buffer.from(await existing.data.arrayBuffer());
      return { storagePath, webp: buf, model: "cache", cached: true };
    }
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  let rawImage: Buffer;
  let usedModel = cfg.primaryModel;

  try {
    rawImage = await runCloudflareModel(
      fetchImpl,
      cfg.accountId,
      cfg.apiToken,
      cfg.primaryModel,
      args.prompt,
      width,
      height,
      args.signal,
    );
  } catch (err) {
    if (args.signal?.aborted) throw err;
    if (!cfg.fallbackModel || cfg.primaryModel === cfg.fallbackModel) return null;
    usedModel = cfg.fallbackModel;
    try {
      rawImage = await runCloudflareModel(
        fetchImpl,
        cfg.accountId,
        cfg.apiToken,
        cfg.fallbackModel,
        args.prompt,
        width,
        height,
        args.signal,
      );
    } catch {
      return null;
    }
  }

  const webp = await sharp(rawImage, { limitInputPixels: 4_000_000 })
    .webp({ quality: 82 })
    .toBuffer();

  if (deps.admin) {
    await deps.admin.storage
      .from(ILLUSTRATION_BUCKET)
      .upload(storagePath, webp, { contentType: "image/webp", upsert: true });
  }

  return { storagePath, webp, model: usedModel, cached: false };
}
