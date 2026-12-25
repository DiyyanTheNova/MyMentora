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
    | "MAKRON_BASE_URL"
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

async function runMakronImage(
  fetchImpl: typeof fetch,
  baseUrl: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/api/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt }),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new Error(`makron_image_http_${res.status}`);
  const json = (await res.json()) as { dataUrl?: string };
  const dataUrl = json.dataUrl;
  if (!dataUrl || !dataUrl.startsWith("data:image/")) throw new Error("makron_image_empty");
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) throw new Error("makron_image_malformed");
  return Buffer.from(dataUrl.slice(commaIdx + 1), "base64");
}

/**
 * Generates an educational illustration via Cloudflare Workers AI (configured primary -> optional fallback model),
 * falling back to Makron Core `/api/image` when Cloudflare is unconfigured/blank.
 * Converts to WebP via sharp and caches in Supabase Storage by prompt SHA-256 hash.
 */
export async function generateIllustration(
  deps: IllustrateDeps,
  args: IllustrateArgs,
): Promise<IllustrateResult | null> {
  const cfg = resolveCfConfig(deps.env);
  const makronUrl = deps.env.ILLUSTRATIONS_ENABLED ? deps.env.MAKRON_BASE_URL : undefined;
  if (!cfg && !makronUrl) return null;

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
  let rawImage: Buffer | null = null;
  let usedModel = cfg?.primaryModel ?? "makron:flux";

  if (cfg) {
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
      if (cfg.fallbackModel && cfg.primaryModel !== cfg.fallbackModel) {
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
          rawImage = null;
        }
      }
    }
  }

  if (!rawImage && makronUrl) {
    usedModel = "makron:image";
    try {
      rawImage = await runMakronImage(fetchImpl, makronUrl, args.prompt, args.signal);
    } catch {
      return null;
    }
  }

  if (!rawImage) return null;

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
