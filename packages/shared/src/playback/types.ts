// ---- Path: /packages/shared/src/playback/types.ts ----
import type { QaAnswerMeta } from "../schemas/api";
import type { PlaybackPointer } from "../schemas/common";

export const PLAYBACK_STATES = [
  "IDLE",
  "TEACHING",
  "HAND_RAISED_FINISHING_STEP",
  "CIRCLING_ANNOTATE",
  "LISTENING_QA",
  "ANSWERING_QA",
  "WAITING_SOCRATIC_INPUT",
  "RESUMING",
  "COMPLETED",
] as const;
export type PlaybackState = (typeof PLAYBACK_STATES)[number];

export type PlaybackContext = {
  state: PlaybackState;
  epoch: number; // increments whenever in-flight async work must be invalidated
  pointer: PlaybackPointer; // step currently playing / last played
  resumePointer: PlaybackPointer | null; // set ONCE per raise (first RAISE_HAND wins); null when none/END/unresolved
  /** AMENDMENT A2: distinguishes "resume target is END" from "not set yet". */
  resumeEnd: boolean;
  returnTo: "LISTENING_QA" | "WAITING_SOCRATIC_INPUT" | null; // where CLOSE_PEN / QA failure returns
  qaContext: "raise_hand" | "socratic_reply";
  startRequested: boolean;
  paused: boolean;
  starved: boolean; // TEACHING but next step not buffered yet
  streamDone: boolean;
  bufferedSteps: number[]; // buffered step count per slide index
  /** AMENDMENT A1: "slide:step" keys of buffered steps that have wait_for_student === true. */
  waitSteps: string[];
  penRequested: boolean; // pen chosen while still finishing the step
  cancelRequested: boolean; // hand lowered while still finishing the step
  followUpRequested: boolean; // hand re-raised during ANSWERING_QA
  snapshot: "none" | "capturing" | "ready" | "failed";
  qaRequestId: string | null;
  qaStepsBuffered: number;
  qaStepsPlayed: number;
  /** AMENDMENT A3: true while a Q&A step is being spoken. */
  qaPlaying: boolean;
  qaDone: boolean;
  qaMeta: QaAnswerMeta | null;
  hintLevel: number; // mirrors server meta, display only
};

export type PlaybackEvent =
  | { type: "START" }
  | { type: "PAUSE" }
  | { type: "UNPAUSE" }
  | { type: "STEP_BUFFERED"; slideIndex: number; stepIndex: number; waitForStudent?: boolean }
  | { type: "STREAM_DONE"; stepCounts: number[] }
  | { type: "STEP_AUDIO_ENDED"; epoch: number }
  | { type: "RAISE_HAND" }
  | { type: "OPEN_PEN" }
  | { type: "CLOSE_PEN"; hasStrokes: boolean }
  | { type: "SNAPSHOT_RESULT"; ok: boolean }
  | { type: "SUBMIT_QA"; requestId: string; reveal?: boolean }
  | { type: "QA_STEP_BUFFERED" }
  | { type: "QA_STEP_ENDED"; epoch: number }
  | { type: "QA_DONE"; meta: QaAnswerMeta }
  | { type: "QA_FAILED" }
  | { type: "CANCEL_QA" }
  | { type: "QUIZ_DONE" }
  | { type: "CONTINUE_LESSON" } // student chooses to move on from a check / hint wait
  | { type: "RESUME_BRIDGE_ENDED"; epoch: number }
  | { type: "SEEK"; pointer: PlaybackPointer };

export type PlaybackEffect =
  | { type: "UNLOCK_AUDIO" }
  | { type: "RIPPLE"; reason: "lesson_start" | "slide_transition" }
  | { type: "PLAY_STEP"; pointer: PlaybackPointer; epoch: number }
  /** AMENDMENT A4a: `qaStep` set when flushing a Q&A sub-view step instead of a main-board step. */
  | { type: "FLUSH_STEP"; pointer: PlaybackPointer; qaStep?: number }
  | { type: "CANCEL_AUDIO_AND_TIMERS" }
  | { type: "PAUSE_AUDIO" }
  | { type: "RESUME_AUDIO" }
  | { type: "PERSIST_PROGRESS"; pointer: PlaybackPointer }
  | { type: "OPEN_QA_PANEL" }
  | { type: "CLOSE_QA_PANEL" }
  | { type: "ENABLE_MIC" }
  | { type: "DISABLE_MIC" }
  | { type: "SHOW_PEN" }
  | { type: "CAPTURE_SNAPSHOT" }
  | { type: "CLEAR_STROKES" }
  /** AMENDMENT A4b: carries the confirmed reveal flag so the effect runner needs no extra state. */
  | { type: "SEND_QA"; requestId: string; reveal: boolean }
  | { type: "ABORT_QA_STREAM" }
  | { type: "PLAY_QA_STEP"; n: number; epoch: number }
  | { type: "OPEN_SUB_VIEW" }
  | { type: "CLOSE_SUB_VIEW" }
  | { type: "PLAY_BRIDGE"; key: "hand_ack" | "resume"; epoch: number }
  /** AMENDMENT A4c: the blueprint's "error toast" (T29) as an explicit effect. */
  | { type: "SHOW_QA_ERROR" }
  | { type: "SHOW_COMPLETION" };
