// ---- Path: /apps/api/src/lib/semaphore.ts ----
import { AppError } from "./errors";

/** Counting semaphore with an optional queue cap (overflow → `capacity`). */
export class Semaphore {
  private available: number;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly max: number,
    private readonly maxQueue = Number.POSITIVE_INFINITY,
  ) {
    if (!Number.isInteger(max) || max < 1) throw new RangeError("Semaphore max must be an integer ≥ 1");
    this.available = max;
  }

  get active(): number {
    return this.max - this.available;
  }
  get queued(): number {
    return this.waiters.length;
  }

  async acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available -= 1;
    } else {
      if (this.waiters.length >= this.maxQueue) throw new AppError("capacity");
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) next(); // hand the slot straight to the next waiter
      else this.available += 1;
    };
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }
}
