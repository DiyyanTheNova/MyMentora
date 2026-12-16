// ---- Path: /apps/api/src/services/ai/budget.ts ----
import { Semaphore } from "../../lib/semaphore";
import { ProviderError } from "./provider";

export type AiRole =
  | "planner"
  | "ocr_vision"
  | "circle_inspect"
  | "stepper"
  | "qa_stream"
  | "socratic_followup"
  | "escalation"
  | "embedding";

export interface RoleBudget {
  maxOutputTokens: number;
  temperature: number;
  timeoutMs: number;
  firstTokenTimeoutMs?: number;
}

/** Exact routing table caps from ARCHITECTURE.md §4.2. */
export const ROLE_BUDGETS: Record<AiRole, RoleBudget> = {
  planner: { maxOutputTokens: 3000, temperature: 0.2, timeoutMs: 60_000 },
  ocr_vision: { maxOutputTokens: 6000, temperature: 0.0, timeoutMs: 45_000 },
  circle_inspect: { maxOutputTokens: 400, temperature: 0.1, timeoutMs: 25_000 },
  stepper: { maxOutputTokens: 6500, temperature: 0.4, timeoutMs: 60_000, firstTokenTimeoutMs: 12_000 },
  qa_stream: { maxOutputTokens: 1200, temperature: 0.4, timeoutMs: 30_000 },
  socratic_followup: { maxOutputTokens: 700, temperature: 0.3, timeoutMs: 20_000 },
  escalation: { maxOutputTokens: 6500, temperature: 0.2, timeoutMs: 30_000 },
  embedding: { maxOutputTokens: 0, temperature: 0, timeoutMs: 20_000 },
};

/**
 * §4.1.7 / S-25 / D29:
 * - Enforces `STRONG_MODEL_CONCURRENCY` semaphore for strong/vision calls.
 * - Enforces `GLOBAL_DAILY_AI_CALL_CAP` in-memory per UTC day -> `rate_limited` / `capacity`.
 */
export class AiBudgetGuard {
  private readonly strongSemaphore: Semaphore;
  private dayKey: string;
  private dailyCalls = 0;

  constructor(
    private readonly dailyCap: number,
    strongConcurrency: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.strongSemaphore = new Semaphore(strongConcurrency);
    this.dayKey = this.currentDay();
  }

  private currentDay(): string {
    return this.now().toISOString().slice(0, 10);
  }

  consumeCall(): void {
    const today = this.currentDay();
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.dailyCalls = 0;
    }
    if (this.dailyCalls >= this.dailyCap) {
      throw new ProviderError("rate_limited", 429, 60_000, "global_daily_ai_call_cap");
    }
    this.dailyCalls += 1;
  }

  get callsToday(): number {
    return this.dailyCalls;
  }

  async withStrongSlot<T>(fn: () => Promise<T>): Promise<T> {
    return this.strongSemaphore.run(fn);
  }
}
