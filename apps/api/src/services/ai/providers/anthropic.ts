// ---- Path: /apps/api/src/services/ai/providers/anthropic.ts ----
import {
  classifyHttpStatus,
  ProviderError,
  type ChatArgs,
  type ChatProvider,
  type ContentPart,
  type Usage,
} from "../provider";

const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com";
const ANTHROPIC_VERSION = "2023-06-01";

function toAnthropicContent(parts: ContentPart[]): Array<Record<string, unknown>> {
  return parts.map((p) => {
    if (p.kind === "text") return { type: "text", text: p.text };
    return {
      type: "image",
      source: {
        type: "base64",
        media_type: p.mime,
        data: p.data.toString("base64"),
      },
    };
  });
}

function readAnthropicError(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    if (typeof parsed.error?.message === "string") return parsed.error.message.slice(0, 200);
  } catch {
    /* non-JSON body */
  }
  return bodyText.slice(0, 200);
}

/**
 * Lightweight HTTPS adapter for Anthropic Claude Messages API.
 * S-13: zero tool/function-calling fields.
 */
export class AnthropicProvider implements ChatProvider {
  readonly name = "anthropic" as const;
  readonly vision = true;

  private readonly endpoint: string;

  constructor(
    private readonly apiKey: string,
    baseUrl: string = ANTHROPIC_DEFAULT_BASE_URL,
  ) {
    this.endpoint = `${baseUrl.replace(/\/+$/, "")}/v1/messages`;
  }

  async complete(a: ChatArgs): Promise<{ text: string; usage: Usage }> {
    const body = {
      model: a.model,
      system: a.system,
      max_tokens: Math.max(1, a.maxOutputTokens),
      temperature: a.temperature,
      messages: [{ role: "user", content: toAnthropicContent(a.parts) }],
    };

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: a.signal,
    }).catch((err: unknown) => {
      if (a.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError(
        "unavailable",
        undefined,
        undefined,
        err instanceof Error ? err.message : "network_error",
      );
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), readAnthropicError(text));
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content ?? [])
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text ?? "")
      .join("");
    return {
      text,
      usage: {
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      },
    };
  }

  async *stream(a: ChatArgs): AsyncIterable<string> {
    const body = {
      model: a.model,
      system: a.system,
      max_tokens: Math.max(1, a.maxOutputTokens),
      temperature: a.temperature,
      stream: true,
      messages: [{ role: "user", content: toAnthropicContent(a.parts) }],
    };

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: a.signal,
    }).catch((err: unknown) => {
      if (a.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError(
        "unavailable",
        undefined,
        undefined,
        err instanceof Error ? err.message : "network_error",
      );
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), readAnthropicError(text));
    }
    if (!res.body) {
      throw new ProviderError("unavailable", 502, undefined, "empty_stream");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const ev = JSON.parse(payload) as {
              type?: string;
              delta?: { type?: string; text?: string };
            };
            if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
              yield ev.delta.text;
            }
          } catch {
            /* ignore non-JSON keepalive lines */
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
