// ---- Path: apps/web/test/tts-plan.test.ts ----
import { describe, expect, it } from "vitest";
import { captionDurationMs, planTiers, watchdogMs } from "../src/lib/tts/plan";

const all = { browser: true, kokoro: true, server: true };

describe("planTiers", () => {
  it("puts the preferred tier first, then remaining available tiers, then the caption timer", () => {
    expect(planTiers("server", "en", all)).toEqual(["server", "browser", "kokoro", "caption"]);
    expect(planTiers("browser", "en", all)).toEqual(["browser", "server", "kokoro", "caption"]);
  });
  it("skips unavailable tiers", () => {
    expect(planTiers("browser", "en", { browser: false, kokoro: false, server: true })).toEqual(["server", "caption"]);
  });
  it("never plans Kokoro for Bangla", () => {
    expect(planTiers("kokoro", "bn", all)).toEqual(["browser", "server", "caption"]);
    expect(planTiers("kokoro", "banglish", all)).not.toContain("kokoro");
  });
  it("always ends with caption, even with nothing available", () => {
    expect(planTiers("browser", "bn", { browser: false, kokoro: false, server: false })).toEqual(["caption"]);
  });
});

describe("timing helpers", () => {
  it("clamps caption duration to 2–25 s", () => {
    expect(captionDurationMs("hi", "en", 1)).toBe(2000);
    expect(captionDurationMs("x".repeat(4000), "en", 1)).toBe(25_000);
  });
  it("watchdog = 1.5 × estimate + 3 s", () => {
    expect(watchdogMs("x".repeat(160), "en", 1)).toBeCloseTo(1.5 * 10_000 + 3000);
  });
});
