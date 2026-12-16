// ---- Path: /packages/shared/test/tokens.test.ts ----
import { describe, expect, it } from "vitest";
import { estimateTokens } from "../src";

describe("estimateTokens", () => {
  it("estimates empty strings as 0", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("uses ~4 chars/token for ASCII and ~1.5 chars/token for Bangla", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcdefgh")).toBe(2);
    expect(estimateTokens("বাংলা")).toBe(4);
    expect(estimateTokens("কখগঘঙচ")).toBe(4);
  });
});
