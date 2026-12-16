// ---- Path: apps/web/test/sse-frames.test.ts ----
import { describe, expect, it } from "vitest";
import { createFrameParser, type SseFrame } from "../src/lib/sse-frames";

function collect(chunks: string[]): SseFrame[] {
  const out: SseFrame[] = [];
  const p = createFrameParser((f) => out.push(f));
  chunks.forEach((c) => p.push(c));
  return out;
}

describe("createFrameParser", () => {
  it("parses id/event/data frames", () => {
    const f = collect(['id: 7\nevent: step\ndata: {"a":1}\n\n']);
    expect(f).toEqual([{ id: "7", event: "step", data: '{"a":1}' }]);
  });
  it("reassembles frames split at arbitrary chunk boundaries", () => {
    const whole = 'id: 1\nevent: slide\ndata: {"x":"hello"}\n\nid: 2\nevent: ping\ndata: {}\n\n';
    const chunks = whole.match(/.{1,5}/gs) ?? [];
    expect(collect(chunks).map((x) => x.id)).toEqual(["1", "2"]);
  });
  it("handles CRLF, including a \\r\\n split across chunks", () => {
    const f = collect(["event: ping\r", "\ndata: {}\r\n\r", "\n"]);
    expect(f).toEqual([{ id: undefined, event: "ping", data: "{}" }]);
  });
  it("ignores comments and joins multi-line data", () => {
    const f = collect([": keep-alive\n\nevent: x\ndata: a\ndata: b\n\n"]);
    expect(f).toEqual([{ id: undefined, event: "x", data: "a\nb" }]);
  });
  it("does not emit a frame without data", () => {
    expect(collect(["id: 3\n\n"])).toEqual([]);
  });
});
