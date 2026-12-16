// ---- Path: /apps/api/src/lib/sse-writer.ts ----
import type { OutgoingHttpHeaders } from "node:http";
import type { FastifyReply } from "fastify";
import { SseEventSchema, type SseEvent } from "@tutor/shared";

export const SSE_HEARTBEAT_MS = 15_000; // §4.4

/**
 * Per-request SSE writer for POST streams (Q&A). Hijacks the reply, so every
 * validation / quota / ownership failure must be answered as JSON BEFORE start().
 * Every frame is validated against SseEventSchema before it is written.
 */
export class RawSse {
  readonly abort = new AbortController();
  private seq = 0;
  private closed = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly reply: FastifyReply) {}

  start(): void {
    this.reply.hijack();
    // Keep headers set by cors/helmet/rate-limit hooks, then force the SSE ones.
    const headers: OutgoingHttpHeaders = {};
    for (const [k, v] of Object.entries(this.reply.getHeaders())) {
      if (v !== undefined) headers[k] = typeof v === "number" ? String(v) : v;
    }
    delete headers["content-length"];
    headers["content-type"] = "text/event-stream; charset=utf-8";
    headers["cache-control"] = "no-store, no-transform";
    headers["connection"] = "keep-alive";
    headers["x-accel-buffering"] = "no";
    this.reply.raw.writeHead(200, headers);
    this.reply.raw.flushHeaders();

    this.reply.raw.on("close", () => {
      if (!this.reply.raw.writableFinished) this.abort.abort();
      this.stopTimer();
      this.closed = true;
    });

    this.timer = setInterval(() => {
      this.send({ event: "ping", data: {} });
    }, SSE_HEARTBEAT_MS);
    this.timer.unref();
  }

  send(event: SseEvent): boolean {
    if (this.closed || this.reply.raw.writableEnded) return false;
    const valid = SseEventSchema.parse(event);
    this.seq += 1;
    return this.reply.raw.write(`id: ${this.seq}\nevent: ${valid.event}\ndata: ${JSON.stringify(valid.data)}\n\n`);
  }

  close(): void {
    this.stopTimer();
    this.closed = true;
    if (!this.reply.raw.writableEnded) this.reply.raw.end();
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
