// ---- Path: /apps/api/src/services/ai/providers/makron.ts ----
import {
  ProviderError,
  classifyHttpStatus,
  stripCodeFences,
  type ChatArgs,
  type ChatProvider,
  type ContentPart,
  type Usage,
} from "../provider";

export interface MakronProviderOptions {
  fetchImpl?: typeof fetch;
}

type MakronMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type MakronChatResponse = {
  text?: unknown;
  reply?: unknown;
  response?: unknown;
  delta?: unknown;
  done?: unknown;
  allKeysFailed?: unknown;
};

function partsToText(parts: ContentPart[]): string {
  return parts
    .map((p) => (p.kind === "text" ? p.text : "[attached image]"))
    .join("\n\n")
    .trim();
}

function buildMakronMessages(args: ChatArgs): MakronMessage[] {
  const userText = partsToText(args.parts);
  const messages: MakronMessage[] = [];
  if (args.system.trim().length > 0) {
    messages.push({ role: "system", content: args.system.trim() });
  }
  if (userText.length > 0) {
    messages.push({ role: "user", content: userText });
  }
  return messages;
}

function extractResponseText(payload: MakronChatResponse): string {
  if (typeof payload.text === "string") return payload.text;
  if (typeof payload.reply === "string") return payload.reply;
  if (typeof payload.response === "string") return payload.response;
  return "";
}

function estimateUsage(messages: MakronMessage[], output: string): Usage {
  const inputChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  return {
    inputTokens: Math.max(1, Math.round(inputChars / 4)),
    outputTokens: Math.max(1, Math.round(output.length / 4)),
  };
}

/**
 * Backup ChatProvider for Makron Lite-Fast LLM Core (`https://llmapi.makron.app`).
 * Live-probed contract:
 *   - GET  /api/health -> { status: "ok", ready: true, streaming: true, tts: true, imageGeneration: true }
 *   - POST /api/chat   -> { messages: [{ role, content }], systemPrompt?, stream? }
 *     - JSON: { text: string, allKeysFailed: boolean }
 *     - SSE:  data: {"delta":"...","text":"..."}\n\n ... data: {"done":true,"text":"..."}\n\n data: [DONE]\n\n
 * Strictly tool-free (S-13 / L-08).
 */
export class MakronProvider implements ChatProvider {
  readonly name = "makron" as const;
  readonly vision = false;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(baseUrl: string, opts: MakronProviderOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async complete(args: ChatArgs): Promise<{ text: string; usage: Usage }> {
    const messages = buildMakronMessages(args);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(args.system.trim() ? { systemPrompt: args.system.trim() } : {}),
          messages,
          stream: false,
        }),
        signal: args.signal,
      });
    } catch (err) {
      if (args.signal.aborted) throw new ProviderError("timeout", undefined, undefined, "makron_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.message : "makron_network");
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), detail.slice(0, 240));
    }

    let json: MakronChatResponse;
    try {
      json = (await res.json()) as MakronChatResponse;
    } catch {
      throw new ProviderError("invalid_output", res.status, undefined, "makron_invalid_json");
    }

    if (json.allKeysFailed === true) {
      throw new ProviderError("unavailable", res.status, undefined, "makron_all_keys_failed");
    }

    const rawText = extractResponseText(json);
    const text = args.json ? stripCodeFences(rawText) : rawText;
    if (!text.trim()) {
      throw new ProviderError("invalid_output", res.status, undefined, "makron_empty_text");
    }
    return { text, usage: estimateUsage(messages, text) };
  }

  async *stream(args: ChatArgs): AsyncIterable<string> {
    const messages = buildMakronMessages(args);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify({
          ...(args.system.trim() ? { systemPrompt: args.system.trim() } : {}),
          messages,
          stream: true,
        }),
        signal: args.signal,
      });
    } catch (err) {
      if (args.signal.aborted) throw new ProviderError("timeout", undefined, undefined, "makron_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.message : "makron_network");
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw classifyHttpStatus(res.status, res.headers.get("retry-after"), detail.slice(0, 240));
    }

    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!ct.includes("text/event-stream") || !res.body) {
      const json = (await res.json().catch(() => null)) as MakronChatResponse | null;
      if (!json) throw new ProviderError("invalid_output", res.status, undefined, "makron_stream_invalid");
      if (json.allKeysFailed === true) {
        throw new ProviderError("unavailable", res.status, undefined, "makron_all_keys_failed");
      }
      const text = extractResponseText(json);
      if (text) yield text;
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let emittedAny = false;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const dataStr = trimmed.slice(5).trim();
          if (!dataStr || dataStr === "[DONE]") continue;

          let frame: MakronChatResponse;
          try {
            frame = JSON.parse(dataStr) as MakronChatResponse;
          } catch {
            continue;
          }

          if (frame.allKeysFailed === true) {
            throw new ProviderError("unavailable", res.status, undefined, "makron_all_keys_failed");
          }

          if (typeof frame.delta === "string" && frame.delta.length > 0) {
            emittedAny = true;
            yield frame.delta;
          } else if (frame.done === true && !emittedAny) {
            const full = extractResponseText(frame);
            if (full) {
              emittedAny = true;
              yield full;
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (args.signal.aborted) throw new ProviderError("timeout", undefined, undefined, "makron_stream_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.message : "makron_stream_error");
    } finally {
      reader.releaseLock();
    }
  }
}
