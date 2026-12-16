// ---- Path: apps/web/test/ink-coords.test.ts ----
import { describe, expect, it } from "vitest";
import { clientToInkPointFromRect } from "../src/lib/overlay/ink-coords";

describe("clientToInkPointFromRect", () => {
  it("maps clientX/clientY accurately under arbitrary pan, zoom (0.41x, 1x, 1.75x), and CSS container offsets", () => {
    for (const zoom of [0.41, 1, 1.75]) {
      const originLeft = 240 + 48; // e.g. sidebar + pan x
      const originTop = 64 - 18; // e.g. header + pan y
      const calRect = {
        getBoundingClientRect: () => ({
          left: originLeft,
          top: originTop,
          width: 100 * zoom,
          height: 100 * zoom,
        }),
      };

      const worldX = 312.5;
      const worldY = 188.25;
      const clientX = originLeft + worldX * zoom;
      const clientY = originTop + worldY * zoom;

      const pt = clientToInkPointFromRect(calRect, clientX, clientY);
      expect(pt).not.toBeNull();
      expect(pt!.x).toBeCloseTo(worldX, 6);
      expect(pt!.y).toBeCloseTo(worldY, 6);
      expect(pt!.scale).toBeCloseTo(zoom, 6);
    }
  });

  it("returns null when calibration rect is missing or collapsed", () => {
    expect(clientToInkPointFromRect(null, 100, 100)).toBeNull();
    expect(
      clientToInkPointFromRect(
        { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 100 }) },
        10,
        10,
      ),
    ).toBeNull();
  });
});
