// ---- Path: apps/web/src/lib/sse-frames.ts ----
// Pure SSE frame parser (no imports) so it is unit-testable without env or DOM.
export type SseFrame = { id: string | undefined; event: string; data: string };

export function createFrameParser(onFrame: (frame: SseFrame) => void): { push(chunk: string): void } {
  let buf = "";
  let id: string | undefined;
  let event = "message";
  let data: string[] = [];

  const dispatch = (): void => {
    if (data.length > 0) onFrame({ id, event, data: data.join("\n") });
    id = undefined;
    event = "message";
    data = [];
  };

  const handleLine = (l: string): void => {
    if (l === "") {
      dispatch();
      return;
    }
    if (l.startsWith(":")) return; // comment / keep-alive
    const i = l.indexOf(":");
    const field = i === -1 ? l : l.slice(0, i);
    let value = i === -1 ? "" : l.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "id") id = value;
    else if (field === "event") event = value;
    else if (field === "data") data.push(value);
  };

  return {
    push(chunk: string): void {
      buf += chunk;
      buf = buf.replace(/\r\n/g, "\n");
      let tail = "";
      if (buf.endsWith("\r")) {
        tail = "\r"; // may be the first half of a split \r\n
        buf = buf.slice(0, -1);
      }
      buf = buf.replace(/\r/g, "\n");
      let nl = buf.indexOf("\n");
      while (nl !== -1) {
        handleLine(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        nl = buf.indexOf("\n");
      }
      buf += tail;
    },
  };
}
