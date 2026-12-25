// ---- Path: apps/web/test/camera.test.ts ----
import { describe, expect, it } from "vitest";
import { computeCenteredCamera, computeFitAllCamera } from "../src/lib/layout/camera";

describe("computeCenteredCamera", () => {
  it("centers a 760x500 card horizontally and vertically on 1440x900 desktop", () => {
    const cam = computeCenteredCamera(
      { width: 1440, height: 900 },
      { left: 0, top: 0, width: 760, height: 500 },
      { top: 64, bottom: 132, side: 24 },
    );
    expect(cam.zoom).toBe(1);
    expect(cam.x).toBe(340);
    // Safe vertical center: 64 + (704 - 500) / 2 = 166
    expect(cam.y).toBe(166);
    expect(cam.y).toBeGreaterThanOrEqual(64);
    expect(cam.y + 500 * cam.zoom).toBeLessThanOrEqual(900 - 132);
  });

  it("centers slide #2 (offset 840px) accurately inside the safe viewport", () => {
    const cam = computeCenteredCamera(
      { width: 1440, height: 900 },
      { left: 840, top: 0, width: 760, height: 500 },
      { top: 64, bottom: 132, side: 24 },
    );
    expect(cam.zoom).toBe(1);
    expect(cam.x + 840 * cam.zoom).toBe(340);
    expect(cam.y).toBe(166);
  });

  it("scales and centers cleanly without clipping on 375px mobile viewport", () => {
    const cam = computeCenteredCamera(
      { width: 375, height: 520 },
      { left: 0, top: 0, width: 760, height: 500 },
      { top: 64, bottom: 124, side: 16 },
    );
    const scaledW = 760 * cam.zoom;
    const scaledH = 500 * cam.zoom;
    expect(cam.x).toBeGreaterThanOrEqual(15);
    expect(cam.x + scaledW).toBeLessThanOrEqual(360);
    expect(cam.y).toBeGreaterThanOrEqual(64);
    expect(cam.y + scaledH).toBeLessThanOrEqual(520 - 124);
  });

  it("pins top to safe top inset when explicit 100% zoom is taller than available height", () => {
    const cam = computeCenteredCamera(
      { width: 1280, height: 600 },
      { left: 0, top: 0, width: 760, height: 700 },
      { top: 64, bottom: 132, side: 24 },
      1,
    );
    expect(cam.zoom).toBe(1);
    expect(cam.x).toBe(260);
    expect(cam.y).toBe(64);
  });
});

describe("computeFitAllCamera", () => {
  it("fits multiple frames inside the safe viewport area", () => {
    const cam = computeFitAllCamera(
      { width: 1440, height: 900 },
      { width: 2440, height: 560 },
      { top: 64, bottom: 132, side: 24 },
    );
    expect(cam.zoom).toBeLessThan(1);
    expect(cam.x).toBeGreaterThanOrEqual(24);
    expect(cam.y).toBeGreaterThanOrEqual(64);
    expect(cam.x + 2440 * cam.zoom).toBeLessThanOrEqual(1440 - 24 + 1);
    expect(cam.y + 560 * cam.zoom).toBeLessThanOrEqual(900 - 132 + 1);
  });
});
