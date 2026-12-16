// ---- Path: /apps/api/src/services/ai/providers/tool-wire-gemini.ts ----
// S-13 / L-08: the ONLY Gemini wire file allowed to carry tool / grounding fields.

export interface GeminiGroundingResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    groundingMetadata?: {
      groundingChunks?: Array<{
        web?: { uri?: string; title?: string };
      }>;
    };
  }>;
}

export function buildGeminiGoogleSearchBody(opts: {
  system: string;
  query: string;
  maxOutputTokens: number;
}): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: "user", parts: [{ text: opts.query }] }],
    tools: [{ google_search: {} }],
    generationConfig: {
      maxOutputTokens: opts.maxOutputTokens,
      temperature: 0.1,
    },
  };
}
