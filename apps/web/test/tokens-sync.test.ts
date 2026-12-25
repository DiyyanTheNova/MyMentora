// ---- Path: apps/web/test/tokens-sync.test.ts ----
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOKENS } from "@tutor/shared";
import { describe, expect, it } from "vitest";

const CSS_PATH = resolve(process.cwd(), "src/app/globals.css");

function readCssVar(css: string, name: string): string | undefined {
  const re = new RegExp(`${name}\\s*:\\s*([^;]+);`, "i");
  return css.match(re)?.[1]?.trim().toLowerCase();
}

describe("design tokens sync (@tutor/shared ↔ globals.css)", () => {
  const css = readFileSync(CSS_PATH, "utf8");

  it("matches every Smooth Warm Cream token in @theme and :root with zero drift", () => {
    expect(readCssVar(css, "--color-paper")).toBe(TOKENS.paper.toLowerCase());
    expect(readCssVar(css, "--color-dot-grid")).toBe(TOKENS.dotGrid.toLowerCase());
    expect(readCssVar(css, "--color-card")).toBe(TOKENS.card.toLowerCase());
    expect(readCssVar(css, "--color-surface-muted")).toBe(TOKENS.surfaceMuted.toLowerCase());
    expect(readCssVar(css, "--surface-muted")).toBe(TOKENS.surfaceMuted.toLowerCase());
    expect(readCssVar(css, "--color-border")).toBe(TOKENS.border.toLowerCase());
    expect(readCssVar(css, "--color-ink")).toBe(TOKENS.ink.toLowerCase());
    expect(readCssVar(css, "--color-ink-muted")).toBe(TOKENS.inkMuted.toLowerCase());
    expect(readCssVar(css, "--color-coral")).toBe(TOKENS.coral.toLowerCase());
    expect(readCssVar(css, "--color-emerald")).toBe(TOKENS.emerald.toLowerCase());
    expect(readCssVar(css, "--color-marker")).toBe(TOKENS.marker.toLowerCase());
    expect(readCssVar(css, "--dot-spacing")).toBe(`${TOKENS.dotSpacingPx}px`);
  });

  it("keeps reserved Raise Hand amber (#F59E0B) absent from globals.css", () => {
    expect(css.toLowerCase()).not.toContain("#f59e0b");
  });
});
