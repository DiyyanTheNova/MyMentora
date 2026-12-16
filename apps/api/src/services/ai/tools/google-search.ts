// ---- Path: /apps/api/src/services/ai/tools/google-search.ts ----
import { z } from "zod";
import { classifyHttpStatus, ProviderError } from "../provider";
import { buildGeminiGoogleSearchBody, type GeminiGroundingResponse } from "../providers/tool-wire-gemini";

export interface GroundingLink {
  title: string;
  uri: string;
}

export interface GroundingOptions {
  googleSearch: boolean;
  /** Security rule: native google_search is disabled whenever untrusted PDF text is in context. */
  hasUntrustedPdfText: boolean;
}

export function canEnableGoogleSearch(opts?: GroundingOptions): boolean {
  return Boolean(opts?.googleSearch && !opts.hasUntrustedPdfText);
}

export const GoogleSearchArgsSchema = z.object({
  query: z.string().trim().min(3).max(120),
});

export interface GoogleSearchResult {
  summary: string;
  sources: GroundingLink[];
}

export async function runGoogleSearch(opts: {
  apiKey: string;
  baseUrl?: string;
  model: string;
  query: string;
  hasUntrustedPdfText: boolean;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<GoogleSearchResult | null> {
  if (!canEnableGoogleSearch({ googleSearch: true, hasUntrustedPdfText: opts.hasUntrustedPdfText })) {
    return null;
  }

  const parsed = GoogleSearchArgsSchema.safeParse({ query: opts.query });
  if (!parsed.success) return null;

  const baseUrl = opts.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  const fetchImpl = opts.fetchImpl ?? fetch;
  const url = `${baseUrl}/models/${encodeURIComponent(opts.model)}:generateContent`;

  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": opts.apiKey,
      },
      body: JSON.stringify(
        buildGeminiGoogleSearchBody({
          system: "Verify the query concisely using Google Search grounding. Plain text only.",
          query: parsed.data.query,
          maxOutputTokens: 400,
        }),
      ),
      signal: opts.signal,
    });
  } catch (err) {
    if (opts.signal.aborted) throw new ProviderError("timeout");
    throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.message : "network_error");
  }

  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    throw classifyHttpStatus(res.status, res.headers.get("retry-after"), errBody.slice(0, 200));
  }

  const data = (await res.json()) as GeminiGroundingResponse;
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const summary = parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  const chunks = data.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: GroundingLink[] = [];
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    if (typeof uri === "string" && /^https?:\/\//i.test(uri)) {
      sources.push({
        title: typeof chunk.web?.title === "string" && chunk.web.title ? chunk.web.title : uri,
        uri,
      });
    }
    if (sources.length >= 3) break;
  }

  return { summary, sources };
}
