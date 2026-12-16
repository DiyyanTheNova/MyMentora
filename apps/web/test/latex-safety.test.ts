// ---- Path: apps/web/test/latex-safety.test.ts ----
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderLatexSafe } from "../src/lib/latex/render";

describe("renderLatexSafe (S-34)", () => {
  it("renders ordinary maths with KaTeX", () => {
    const r = renderLatexSafe("x^2 + 5x - 6 = 0", true);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.html).toContain("katex");
  });

  it("denies link / file / macro commands before KaTeX ever sees them", () => {
    const bad = [
      "\\href{javascript:alert(1)}{x}",
      "\\url{https://evil.example}",
      "\\includegraphics{a.png}",
      "\\htmlClass{a}{x}",
      "\\htmlData{a=b}{x}",
      "\\def\\a{b}",
      "\\newcommand{\\a}{b}",
      "\\input{secrets}",
      "\\write18{ls}",
      "\\csname x\\endcsname",
    ];
    for (const latex of bad) {
      const r = renderLatexSafe(latex, false);
      expect(r.ok, latex).toBe(false);
      if (!r.ok) expect(r.reason).toBe("denied");
    }
  });

  it("never emits an anchor or script even for sneaky input", () => {
    for (const latex of ["\\ href{x}{y}", "\\text{<script>alert(1)</script>}", "\\text{<a href=\"x\">k</a>}"]) {
      const r = renderLatexSafe(latex, false);
      if (r.ok) {
        expect(r.html).not.toMatch(/<script/i);
        expect(r.html).not.toMatch(/<a[\s>]/i);
      }
    }
  });

  it("falls back (ok:false) on malformed LaTeX instead of throwing", () => {
    const r = renderLatexSafe("\\frac{", true);
    expect(r.ok).toBe(false);
  });

  it("rejects over-long input", () => {
    const r = renderLatexSafe("x".repeat(601), true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("too_long");
  });

  it("caps absurd sizes (maxSize)", () => {
    const r = renderLatexSafe("\\rule{1000em}{1em}", false);
    if (r.ok) {
      expect(r.html).toContain("20em");
      expect(r.html).not.toContain("border-right-width:1000em");
    }
  });
});

describe("L-01 / S-34 source gate", () => {
  it("only LatexSlot.tsx contains the raw-HTML React prop", () => {
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
      });
    const hits = walk(root)
      .filter((f) => readFileSync(f, "utf8").includes("dangerouslySetInnerHTML"))
      .map((f) => basename(f));
    expect(hits).toEqual(["LatexSlot.tsx"]);
  });
});
