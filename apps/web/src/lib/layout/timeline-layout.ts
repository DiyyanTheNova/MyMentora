// ---- Path: apps/web/src/lib/layout/timeline-layout.ts ----
import type { ActionOf } from "./action-types";
import { clamp, r2 } from "./scale";
import { wrapText } from "./text";

export type TimelineAction = ActionOf<"draw_timeline">;
export type TimelineEventOut = {
  id: string;
  x: number;
  y: number;
  dateLabel: string;
  dateX: number;
  dateY: number;
  labelLines: string[];
  labelX: number;
  labelY: number;
  detailLines: string[];
  detailY: number;
  anchor: "start" | "middle" | "end";
  emphasis: boolean;
};
export type TimelineLayout = {
  width: number;
  height: number;
  orientation: "horizontal" | "vertical";
  axis: { x1: number; y1: number; x2: number; y2: number };
  events: TimelineEventOut[];
};

const CHAR_W = 7;
const LINE_H = 15;

/** A horizontal timeline falls back to vertical below 480 px so labels never collide on phones. */
export function layoutTimeline(a: TimelineAction, width: number): TimelineLayout {
  return a.orientation === "horizontal" && width >= 480 ? horizontal(a, width) : vertical(a, width);
}

function horizontal(a: TimelineAction, width: number): TimelineLayout {
  const padX = 44;
  const n = a.events.length;
  const step = n > 1 ? Math.max(1, width - 2 * padX) / (n - 1) : 0;
  const maxChars = clamp(Math.floor((step * 1.8) / CHAR_W), 8, 26);
  const wrapped = a.events.map((e) => wrapText(e.label, maxChars, 3));
  const m = Math.max(1, ...wrapped.map((l) => l.length));
  const reach = 36 + LINE_H * m;
  const axisY = reach;
  const events: TimelineEventOut[] = a.events.map((e, i) => {
    const x = r2(padX + i * step);
    const lines = wrapped[i] ?? [];
    const above = i % 2 === 0;
    const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
    return {
      id: e.id,
      x,
      y: axisY,
      dateLabel: e.date_label,
      dateX: x,
      dateY: above ? axisY - 14 : axisY + 22,
      labelLines: lines,
      labelX: x,
      labelY: above ? axisY - 32 - (lines.length - 1) * LINE_H : axisY + 40,
      detailLines: [],
      detailY: 0,
      anchor,
      emphasis: e.emphasis,
    };
  });
  return { width, height: 2 * reach, orientation: "horizontal", axis: { x1: padX, y1: axisY, x2: width - padX, y2: axisY }, events };
}

function vertical(a: TimelineAction, width: number): TimelineLayout {
  const axisX = 28;
  const textX = axisX + 22;
  const maxChars = clamp(Math.floor((width - textX - 12) / CHAR_W), 10, 60);
  let y = 14;
  const events: TimelineEventOut[] = a.events.map((e) => {
    const lines = wrapText(e.label, maxChars, 3);
    const detail = e.detail ? wrapText(e.detail, maxChars, 3) : [];
    const top = y;
    y += 30 + lines.length * LINE_H + detail.length * 14 + 12;
    return {
      id: e.id,
      x: axisX,
      y: top + 8,
      dateLabel: e.date_label,
      dateX: textX,
      dateY: top + 12,
      labelLines: lines,
      labelX: textX,
      labelY: top + 30,
      detailLines: detail,
      detailY: top + 30 + lines.length * LINE_H + 2,
      anchor: "start",
      emphasis: e.emphasis,
    };
  });
  const first = events[0];
  const last = events[events.length - 1];
  return {
    width,
    height: y + 4,
    orientation: "vertical",
    axis: { x1: axisX, y1: first?.y ?? 0, x2: axisX, y2: last?.y ?? 0 },
    events,
  };
}
