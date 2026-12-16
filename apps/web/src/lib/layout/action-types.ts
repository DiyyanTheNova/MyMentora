// ---- Path: apps/web/src/lib/layout/action-types.ts ----
import type { CanvasAction, CanvasActionType } from "@tutor/shared";

/** Narrow the CanvasAction union to one action type. */
export type ActionOf<T extends CanvasActionType> = Extract<CanvasAction, { type: T }>;
