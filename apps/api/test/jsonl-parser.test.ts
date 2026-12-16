// ---- Path: /apps/api/test/jsonl-parser.test.ts ----
import { describe, expect, it } from "vitest";
import { JsonlParser } from "../src/services/ai/jsonl-parser";

describe("JsonlParser", () => {
  it("reassembles JSON objects split across arbitrary network chunks", () => {
    const parser = new JsonlParser();
    const r1 = parser.push('{"t":"slide","id":"s1",');
    expect(r1.items).toHaveLength(0);

    const r2 = parser.push('"title":"Intro","source_pages":[]}\n{"t":"step","slide_id":"s1",');
    expect(r2.items).toEqual([{ t: "slide", id: "s1", title: "Intro", source_pages: [] }]);

    const r3 = parser.push('"id":"s1_t1","speech_text":"Hello {world}"}');
    expect(r3.items).toEqual([
      { t: "step", slide_id: "s1", id: "s1_t1", speech_text: "Hello {world}" },
    ]);
    expect(parser.flush().items).toHaveLength(0);
  });

  it("strips markdown fences, <think> reasoning blocks, and trailing closing braces", () => {
    const parser = new JsonlParser();
    const out = parser.push(
      '<think>internal reasoning</think>\n```json\n{"t":"slide","id":"s1","title":"Test","source_pages":[]}\n```\n}\n',
    );
    expect(out.items).toEqual([{ t: "slide", id: "s1", title: "Test", source_pages: [] }]);
    expect(out.errors).toHaveLength(0);
    expect(parser.flush().errors).toHaveLength(0);
  });

  it("handles escaped quotes and braces inside string values", () => {
    const parser = new JsonlParser();
    const out = parser.push('{"t":"step","id":"s1_t1","speech_text":"Say \\"hi\\" } now"}\n');
    expect(out.items).toEqual([{ t: "step", id: "s1_t1", speech_text: 'Say "hi" } now' }]);
  });
});
