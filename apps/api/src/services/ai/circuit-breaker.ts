// ---- Path: /apps/api/src/services/ai/circuit-breaker.ts ----
import { chainKey } from "./chain";
import type { ChainEntry, ProviderError } from "./provider";

interface BreakerState {
  consecutiveFailures: number;
  openUntilMs: number;
}

const FAILURE_THRESHOLD = 3;
const DEFAULT_OPEN_MS = 60_000;

/**
 * §4.1.3: Keyed by `(provider, model)`.
 * - 3 consecutive failures → open 60 s.
 * - HTTP 429 with `Retry-After` opens that entry for `min(retryAfter, 60 s)`.
 * - First failure still triggers immediate failover in `router.ts` without blocking healthy entries.
 */
export class CircuitBreakerRegistry {
  private readonly states = new Map<string, BreakerState>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  isOpen(entry: ChainEntry): boolean {
    const st = this.states.get(chainKey(entry));
    if (!st) return false;
    if (st.openUntilMs > this.now()) return true;
    if (st.openUntilMs > 0) {
      st.openUntilMs = 0;
      st.consecutiveFailures = 0;
    }
    return false;
  }

  recordSuccess(entry: ChainEntry): void {
    this.states.delete(chainKey(entry));
  }

  recordFailure(entry: ChainEntry, error: ProviderError): void {
    const k = chainKey(entry);
    const st = this.states.get(k) ?? { consecutiveFailures: 0, openUntilMs: 0 };
    st.consecutiveFailures += 1;

    if (error.kind === "rate_limited" && error.retryAfterMs !== undefined && error.retryAfterMs > 0) {
      st.openUntilMs = this.now() + Math.min(error.retryAfterMs, DEFAULT_OPEN_MS);
    } else if (st.consecutiveFailures >= FAILURE_THRESHOLD) {
      st.openUntilMs = this.now() + DEFAULT_OPEN_MS;
    }

    this.states.set(k, st);
  }
}
