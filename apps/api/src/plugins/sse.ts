// ---- Path: /apps/api/src/plugins/sse.ts ----
import fp from "fastify-plugin";
import type { FastifyReply } from "fastify";
import type { OutgoingHttpHeaders } from "node:http";
import { SseEventSchema, type SseEvent } from "@tutor/shared";
import { AppError } from "../lib/errors";

export interface SseStream {
  /** Aborts when the client disconnects. */
  readonly signal: AbortSignal;
  /** Parsed `Last-Event-ID` header (null when absent/invalid). */
  readonly lastEventId: number | null;
  /** Validates against SseEventSchema, then writes one frame. Returns false once the stream is closed. */
  send(event: SseEvent["event"], data: unknown, id?: number): Promise<boolean>;
  close(): void;
}

declare module "fastify" {
  interface FastifyReply {
    /** Hijacks the reply and starts an SSE stream. The route handler must `return reply` afterwards. */
    sse(opts: { ownerId: string }): SseStream;
  }
}

const HEARTBEAT_MS = 15_000;
const MAX_STREAMS_PER_OWNER = 2;

export const ssePlugin = fp(async (app) => {
  const active = new Map<string, number>();

  app.decorateReply("sse", function (this: FastifyReply, opts: { ownerId: string }): SseStream {
    const count = active.get(opts.ownerId) ?? 0;
    if (count >= MAX_STREAMS_PER_OWNER) throw new AppError("rate_limited", { messageKey: "err.too_many_streams" });
    active.set(opts.ownerId, count + 1);

    const rawHeader = this.request.headers["last-event-id"];
    const parsedId = typeof rawHeader === "string" && /^\d{1,12}$/.test(rawHeader) ? Number(rawHeader) : null;

    const raw = this.raw;
    const ac = new AbortController();
    let closed = false;
    let seq = (parsedId ?? 0) + 1;

    // hijack() skips onSend, so carry over CORS/helmet headers already set on the reply.
    const inherited = this.getHeaders() as OutgoingHttpHeaders;
    this.hijack();
    raw.writeHead(200, {
      ...inherited,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    raw.flushHeaders();

    const waitDrain = () =>
      new Promise<void>((resolve) => {
        const done = () => {
          raw.off("drain", done);
          raw.off("close", done);
          resolve();
        };
        raw.once("drain", done);
        raw.once("close", done);
      });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      const n = (active.get(opts.ownerId) ?? 1) - 1;
      if (n <= 0) active.delete(opts.ownerId);
      else active.set(opts.ownerId, n);
      ac.abort();
      if (!raw.writableEnded) raw.end();
    };

    const send: SseStream["send"] = async (event, data, id) => {
      if (closed) return false;
      const parsed = SseEventSchema.safeParse({ event, data });
      if (!parsed.success) throw new Error(`refusing to write invalid SSE event "${event}"`);
      let frameId: number | undefined;
      if (event !== "ping") {
        frameId = id ?? seq;
        seq = Math.max(seq, frameId + 1);
      }
      const frame =
        (frameId === undefined ? "" : `id: ${frameId}\n`) +
        `event: ${parsed.data.event}\ndata: ${JSON.stringify(parsed.data.data)}\n\n`;
      if (!raw.write(frame)) await waitDrain();
      return !closed;
    };

    const heartbeat = setInterval(() => {
      send("ping", {}).catch(() => undefined);
    }, HEARTBEAT_MS);
    heartbeat.unref();

    raw.on("close", cleanup);
    raw.on("error", cleanup);

    return { signal: ac.signal, lastEventId: parsedId, send, close: cleanup };
  });
});
