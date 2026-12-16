// ---- Path: /apps/api/src/services/lessons/stream-hub.ts ----
import { SseEventSchema, type SseEvent } from "@tutor/shared";
import type { Logger } from "../../lib/logger";

export interface SequencedSseFrame {
  seq: number;
  event: SseEvent;
}

export type StreamSubscriber = (frame: SequencedSseFrame) => void;

interface LessonChannel {
  lessonId: string;
  ownerId: string;
  frames: SequencedSseFrame[];
  subscribers: Set<StreamSubscriber>;
  abortController: AbortController;
  done: boolean;
  orphanTimer: ReturnType<typeof setTimeout> | null;
  ttlTimer: ReturnType<typeof setTimeout> | null;
}

export const MAX_STREAMS_PER_OWNER = 2; // §4.4 / S-25
export const ORPHAN_ABORT_MS = 90_000; // §4.3: abort only after 90 s with zero subscribers
export const BUFFER_TTL_MS = 10 * 60_000; // §1: replay buffer TTL 10 min

/**
 * D14: Single-instance in-memory LessonStreamHub.
 * - Monotonic `seq` per stream
 * - Replay buffer for `Last-Event-ID` reconnects
 * - Max 2 concurrent streams per owner
 * - 90 s orphan abort when 0 subscribers remain
 */
export class LessonStreamHub {
  private readonly channels = new Map<string, LessonChannel>();
  private readonly ownerStreamCounts = new Map<string, number>();

  constructor(
    private readonly logger: Logger,
    private readonly orphanAbortMs: number = ORPHAN_ABORT_MS,
  ) {}

  getOrCreateChannel(lessonId: string, ownerId: string): LessonChannel {
    const existing = this.channels.get(lessonId);
    if (existing) return existing;

    const channel: LessonChannel = {
      lessonId,
      ownerId,
      frames: [],
      subscribers: new Set(),
      abortController: new AbortController(),
      done: false,
      orphanTimer: null,
      ttlTimer: null,
    };
    this.channels.set(lessonId, channel);
    return channel;
  }

  hasActiveChannel(lessonId: string): boolean {
    const ch = this.channels.get(lessonId);
    return Boolean(ch && !ch.done);
  }

  getAbortSignal(lessonId: string): AbortSignal | undefined {
    return this.channels.get(lessonId)?.abortController.signal;
  }

  publish(lessonId: string, rawEvent: SseEvent): void {
    const channel = this.channels.get(lessonId);
    if (!channel) return;

    const validated = SseEventSchema.parse(rawEvent);
    const frame: SequencedSseFrame = {
      seq: channel.frames.length + 1,
      event: validated,
    };
    channel.frames.push(frame);

    for (const sub of channel.subscribers) {
      try {
        sub(frame);
      } catch (err) {
        this.logger.warn(
          { lessonId, err: err instanceof Error ? err.message : "subscriber_error" },
          "stream_hub.subscriber_failed",
        );
      }
    }

    if (validated.event === "lesson.done" || validated.event === "error") {
      channel.done = true;
      if (channel.orphanTimer) {
        clearTimeout(channel.orphanTimer);
        channel.orphanTimer = null;
      }
      if (!channel.ttlTimer) {
        channel.ttlTimer = setTimeout(() => {
          this.channels.delete(lessonId);
        }, BUFFER_TTL_MS);
        channel.ttlTimer.unref();
      }
    }
  }

  subscribe(
    lessonId: string,
    ownerId: string,
    lastEventId: number,
    subscriber: StreamSubscriber,
  ): (() => void) | null {
    const activeForOwner = this.ownerStreamCounts.get(ownerId) ?? 0;
    if (activeForOwner >= MAX_STREAMS_PER_OWNER) {
      return null;
    }

    const channel = this.getOrCreateChannel(lessonId, ownerId);
    if (channel.orphanTimer) {
      clearTimeout(channel.orphanTimer);
      channel.orphanTimer = null;
    }

    this.ownerStreamCounts.set(ownerId, activeForOwner + 1);

    // Replay buffered events strictly newer than Last-Event-ID
    for (const frame of channel.frames) {
      if (frame.seq > lastEventId) {
        subscriber(frame);
      }
    }

    if (!channel.done) {
      channel.subscribers.add(subscriber);
    }

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;

      channel.subscribers.delete(subscriber);
      const current = this.ownerStreamCounts.get(ownerId) ?? 1;
      if (current <= 1) this.ownerStreamCounts.delete(ownerId);
      else this.ownerStreamCounts.set(ownerId, current - 1);

      if (!channel.done && channel.subscribers.size === 0 && !channel.orphanTimer) {
        channel.orphanTimer = setTimeout(() => {
          this.logger.info({ lessonId }, "stream_hub.orphan_abort");
          channel.abortController.abort();
          this.channels.delete(lessonId);
        }, this.orphanAbortMs);
        channel.orphanTimer.unref();
      }
    };
  }

  closeAll(): void {
    for (const ch of this.channels.values()) {
      if (ch.orphanTimer) clearTimeout(ch.orphanTimer);
      if (ch.ttlTimer) clearTimeout(ch.ttlTimer);
      ch.abortController.abort();
    }
    this.channels.clear();
    this.ownerStreamCounts.clear();
  }
}
