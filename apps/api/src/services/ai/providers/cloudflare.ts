// ---- Path: /apps/api/src/services/ai/providers/cloudflare.ts ----
import { OpenAICompatibleProvider } from "./openai";

/**
 * Cloudflare Workers AI ChatProvider using the OpenAI-compatible `/ai/v1/chat/completions` endpoint.
 */
export class CloudflareProvider extends OpenAICompatibleProvider {
  constructor(accountId: string, apiToken: string, fetchImpl?: typeof fetch) {
    const cleanId = encodeURIComponent(accountId.trim());
    super(apiToken, `https://api.cloudflare.com/client/v4/accounts/${cleanId}/ai/v1`, {
      name: "cloudflare",
      vision: false,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
  }
}
