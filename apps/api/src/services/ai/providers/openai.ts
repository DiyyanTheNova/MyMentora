// ---- Path: /apps/api/src/services/ai/providers/openai.ts ----
import {
  classifyHttpStatus,
  parseRetryAfterMs,
  ProviderError,
  stripCodeFences,
  type ChatArgs,
  type ChatProvider,
  type EmbedArgs,
  type EmbedProvider,
  type ProviderName,
  type Usage,
} from "../provider";

interface OpenAIChatCompletion {
  choices?: Array<{
    message?: { content?: string | null };
    delta?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

type OpenAIMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

function isGroqReasoningModel(providerName: ProviderName, baseUrl: string, model: string): boolean {
  if (providerName !== "groq" || baseUrl.toLowerCase().includes("ngrok")) return false;
  const lower = model.toLowerCase();
  return lower.includes("gpt-oss") || lower.includes("qwen") || lower.includes("deepseek");
}

async function assertValidResponse(res: Response, providerName: ProviderName): Promise<void> {
  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const retryAfter = res.headers.get("retry-after");
  if (contentType.includes("text/html")) {
    const htmlSnippet = await res.text().catch(() => "");
    throw new ProviderError(
      "unavailable",
      res.status || 502,
      parseRetryAfterMs(retryAfter),
      `html_interstitial: ${htmlSnippet.slice(0, 120)}`,
    );
  }
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    if (
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504 ||
      (providerName === "muxai" && (res.status === 403 || res.status === 404))
    ) {
      throw new ProviderError(
        "unavailable",
        res.status,
        parseRetryAfterMs(retryAfter),
        errBody.slice(0, 200),
      );
    }
    throw classifyHttpStatus(res.status, retryAfter, errBody.slice(0, 200));
  }
}

function buildUserContent(args: ChatArgs): OpenAIMessageContent {
  const hasImages = args.parts.some((p) => p.kind === "image");
  if (!hasImages) {
    return args.parts
      .filter((p): p is { kind: "text"; text: string } => p.kind === "text")
      .map((p) => p.text)
      .join("\n\n");
  }

  return args.parts.map((part) =>
    part.kind === "text"
      ? { type: "text" as const, text: part.text }
      : {
          type: "image_url" as const,
          image_url: { url: `data:${part.mime};base64,${part.data.toString("base64")}` },
        },
  );
}

/**
 * OpenAI-compatible chat & embeddings adapter powering Groq (`GROQ_BASE_URL`) and OpenAI (`OPENAI_BASE_URL`).
 * - Sends `reasoning_effort: "low"` and `include_reasoning: false` for Groq reasoning models.
 * - Supports multimodal base64 image parts.
 * - Strips markdown code fences before JSON output is returned.
 * - ZERO tool/function calling parameters (S-13 / L-08).
 */
export class OpenAICompatibleProvider implements ChatProvider, EmbedProvider {
  readonly name: ProviderName;
  readonly vision: boolean;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = "https://api.groq.com/openai/v1",
    options?: {
      name?: ProviderName;
      vision?: boolean;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.name =
      options?.name ?? (baseUrl.toLowerCase().includes("groq.com") ? "groq" : "openai");
    this.vision = options?.vision ?? this.name === "openai";
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  private buildBody(args: ChatArgs, stream: boolean): Record<string, unknown> {
    if (!this.vision && args.parts.some((p) => p.kind === "image")) {
      throw new ProviderError("unsupported", undefined, undefined, `${this.name}_no_vision`);
    }

    const body: Record<string, unknown> = {
      model: args.model,
      messages: [
        { role: "system", content: args.system },
        { role: "user", content: buildUserContent(args) },
      ],
      max_tokens: args.maxOutputTokens,
      temperature: args.temperature,
      stream,
    };

    if (isGroqReasoningModel(this.name, this.baseUrl, args.model)) {
      body.reasoning_effort = "low";
      body.include_reasoning = false;
    }

    const isCloudflare =
      this.name === "cloudflare" || this.baseUrl.toLowerCase().includes("api.cloudflare.com");
    if (args.json && !isCloudflare) {
      body.response_format = { type: "json_object" };
    }

    return body;
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`, // §4.1: key in header only
    };
    if (this.name === "muxai" || this.baseUrl.toLowerCase().includes("ngrok")) {
      headers["ngrok-skip-browser-warning"] = "true";
    }
    return headers;
  }

  async complete(args: ChatArgs): Promise<{ text: string; usage: Usage }> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(this.buildBody(args, false)),
        signal: args.signal,
      });
    } catch (err) {
      if (args.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError(
        "unavailable",
        undefined,
        undefined,
        err instanceof Error ? err.message : "network_error",
      );
    }

    await assertValidResponse(res, this.name);

    let data: OpenAIChatCompletion;
    try {
      data = (await res.json()) as OpenAIChatCompletion;
    } catch {
      throw new ProviderError("unavailable", 502, undefined, "invalid_upstream_json");
    }
    const rawText = data.choices?.[0]?.message?.content ?? "";
    const text = args.json ? stripCodeFences(rawText) : rawText;
    if (!text.trim()) {
      throw new ProviderError("invalid_output", 200, undefined, `empty_${this.name}_response`);
    }

    return {
      text,
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      },
    };
  }

  async *stream(args: ChatArgs): AsyncIterable<string> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify(this.buildBody(args, true)),
        signal: args.signal,
      });
    } catch (err) {
      if (args.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError(
        "unavailable",
        undefined,
        undefined,
        err instanceof Error ? err.message : "network_error",
      );
    }

    await assertValidResponse(res, this.name);

    if (!res.body) {
      throw new ProviderError("unavailable", 502, undefined, "missing_stream_body");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx: number;
        while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (!line.startsWith("data:")) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === "[DONE]") continue;

          try {
            const parsed = JSON.parse(payloadStr) as OpenAIChatCompletion;
            const delta = parsed.choices?.[0]?.delta?.content;
            // Ignore empty/null reasoning chunks where delta.content is absent
            if (typeof delta === "string" && delta.length > 0) {
              yield delta;
            }
          } catch {
            // Skip malformed SSE chunk
          }
        }
      }
    } catch (err) {
      if (args.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError(
        "unavailable",
        undefined,
        undefined,
        err instanceof Error ? err.message : "stream_aborted",
      );
    } finally {
      reader.releaseLock();
    }
  }

  async embedBatch(args: EmbedArgs): Promise<number[][]> {
    if (args.texts.length === 0) return [];
    const url = `${this.baseUrl.replace(/\/+$/, "")}/embeddings`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: this.buildHeaders(),
        body: JSON.stringify({
          model: args.model,
          input: args.texts,
          dimensions: args.outputDimensionality,
        }),
        signal: args.signal,
      });
    } catch {
      if (args.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError("unavailable");
    }

    await assertValidResponse(res, this.name);

    const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
    const vectors = (data.data ?? []).map((item) => item.embedding ?? []);
    if (
      vectors.length !== args.texts.length ||
      vectors.some((v) => v.length !== args.outputDimensionality)
    ) {
      throw new ProviderError("invalid_output", 200, undefined, "invalid_embedding_dimensions");
    }
    return vectors;
  }
}

export { OpenAICompatibleProvider as OpenAIProvider };
