// ---- Path: /apps/api/src/services/ai/providers/gemini.ts ----
import {
  classifyHttpStatus,
  ProviderError,
  stripCodeFences,
  type ChatArgs,
  type ChatProvider,
  type EmbedArgs,
  type EmbedProvider,
  type Usage,
} from "../provider";

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
}

export class GeminiProvider implements ChatProvider, EmbedProvider {
  readonly name = "gemini" as const;
  readonly vision = true;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = "https://generativelanguage.googleapis.com/v1beta",
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private buildBody(args: ChatArgs): Record<string, unknown> {
    const userParts: GeminiPart[] = args.parts.map((p) =>
      p.kind === "text"
        ? { text: p.text }
        : { inlineData: { mimeType: p.mime, data: p.data.toString("base64") } },
    );

    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: args.maxOutputTokens,
      temperature: args.temperature,
    };

    if (args.json) {
      generationConfig.responseMimeType = "application/json";
    }

    return {
      systemInstruction: { parts: [{ text: args.system }] },
      contents: [{ role: "user", parts: userParts }],
      generationConfig,
    };
  }

  private extractText(payload: GeminiResponse): string {
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    return parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text ?? "")
      .join("");
  }

  async complete(args: ChatArgs): Promise<{ text: string; usage: Usage }> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(args.model)}:generateContent`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey, // §4.1: API key in header only, never URL
        },
        body: JSON.stringify(this.buildBody(args)),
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

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), errBody.slice(0, 200));
    }

    const data = (await res.json()) as GeminiResponse;
    const rawText = this.extractText(data);
    const text = args.json ? stripCodeFences(rawText) : rawText;
    if (!text.trim()) {
      throw new ProviderError("invalid_output", 200, undefined, "empty_gemini_response");
    }

    return {
      text,
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      },
    };
  }

  async *stream(args: ChatArgs): AsyncIterable<string> {
    const url = `${this.baseUrl}/models/${encodeURIComponent(args.model)}:streamGenerateContent?alt=sse`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(this.buildBody(args)),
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

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), errBody.slice(0, 200));
    }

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
            const parsed = JSON.parse(payloadStr) as GeminiResponse;
            const delta = this.extractText(parsed);
            if (delta) yield delta;
          } catch {
            // Skip malformed SSE event frame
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
    const url = `${this.baseUrl}/models/${encodeURIComponent(args.model)}:batchEmbedContents`;
    const requests = args.texts.map((text) => ({
      model: `models/${args.model}`,
      content: { parts: [{ text }] },
      outputDimensionality: args.outputDimensionality,
    }));

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({ requests }),
        signal: args.signal,
      });
    } catch {
      if (args.signal.aborted) throw new ProviderError("timeout");
      throw new ProviderError("unavailable");
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), errBody.slice(0, 200));
    }

    const data = (await res.json()) as { embeddings?: Array<{ values?: number[] }> };
    const vectors = (data.embeddings ?? []).map((e) => e.values ?? []);
    if (
      vectors.length !== args.texts.length ||
      vectors.some((v) => v.length !== args.outputDimensionality)
    ) {
      throw new ProviderError("invalid_output", 200, undefined, "invalid_embedding_dimensions");
    }
    return vectors;
  }
}
