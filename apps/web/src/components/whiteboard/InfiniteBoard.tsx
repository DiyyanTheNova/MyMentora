// ---- Path: apps/web/src/components/whiteboard/InfiniteBoard.tsx ----
"use client";
import { TOKENS, type Slide } from "@tutor/shared";
import {
  ChevronLeft,
  LocateFixed,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  PenTool,
  Play,
  Plus,
  Printer,
  SendHorizontal,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { getStroke } from "perfect-freehand";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { FONT_DISPLAY } from "../../lib/board-style";
import { splitCaption } from "../../lib/caption";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { boardActions, planBoard } from "../../lib/layout/board-state";
import {
  clampBoardZoom,
  computeCenteredCamera,
  computeFitAllCamera,
  type Camera,
  type SafeInsets,
} from "../../lib/layout/camera";
import { clientToInkPointFromRect, strokeHitsEraser } from "../../lib/overlay/ink-coords";
import { outlineToPath, type StrokePoint } from "../../lib/overlay/stroke-path";
import { loadPrefs, type TutorPersonaId } from "../../lib/prefs";
import { RaiseHandButton } from "../controls/RaiseHandButton";
import { VoiceCommandBadge } from "../controls/VoiceCommandBadge";
import { VoiceModelPicker } from "../controls/VoiceModelPicker";
import { usePlayer } from "../player/PlayerProvider";
import { ApiProvidersButton } from "../settings/ApiProvidersButton";
import { TutorAvatar, TutorPickerModal } from "../tutor/TutorPickerModal";
import { BoardToolDock, type BoardTool, type InkColor } from "./BoardToolDock";
import { LivePencilCursor } from "./LivePencilCursor";
import { SlotFlow, type BlockActionKind } from "./SlotFlow";
import { IllustrationSlot } from "./slots/IllustrationSlot";

const FRAME_WIDTH = 760;
const FRAME_GAP = 80;
const EXTEND_CARD_WIDTH = 280;
const ERASER_RADIUS_PX = 20;
const SPEED_STEPS = [0.8, 1, 1.25, 1.5] as const;

type WorldStroke = {
  id: string;
  kind: "pen" | "highlighter";
  color: string;
  points: StrokePoint[];
};

function FrameCard({
  slide,
  index,
  active,
  stepIndex,
  revealed,
  stepProgress,
  isLiveStep,
  paused,
  playbackRate,
  canSeek,
  cardRef,
  onSeek,
  onOpenPage,
  onAnswer,
  onBlockAction,
}: {
  slide: Slide;
  index: number;
  active: boolean;
  stepIndex: number;
  revealed?: ReadonlySet<string> | undefined;
  stepProgress?: number | undefined;
  isLiveStep?: boolean | undefined;
  paused?: boolean | undefined;
  playbackRate?: number | undefined;
  canSeek: boolean;
  cardRef?: (el: HTMLElement | null) => void;
  onSeek: (i: number) => void;
  onOpenPage?: ((page: number) => void) | undefined;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
  onBlockAction?: ((kind: BlockActionKind, label: string) => void) | undefined;
}) {
  const { t } = useLocale();
  const localCardRef = useRef<HTMLElement | null>(null);
  const pencilRef = useRef<HTMLDivElement | null>(null);
  const plan = useMemo(
    () => planBoard(boardActions(slide, stepIndex, active ? revealed : undefined)),
    [slide, stepIndex, active, revealed],
  );
  const currentStepActions = active ? slide.steps[stepIndex]?.canvas_actions : undefined;

  return (
    <section
      ref={(el) => {
        localCardRef.current = el;
        cardRef?.(el);
      }}
      id={active ? "board-capture-root" : undefined}
      onClick={() => {
        if (!active && canSeek) onSeek(index);
      }}
      className={`board-frame-card relative shrink-0 rounded-2xl px-6 py-6 transition-[opacity,box-shadow,border-color] duration-200 ${
        active
          ? "opacity-100"
          : `opacity-[0.45] hover:opacity-100 focus-within:opacity-100 ${canSeek ? "cursor-pointer" : ""}`
      }`}
      style={{
        width: FRAME_WIDTH,
        minHeight: 500,
        backgroundColor: TOKENS.card,
        border: active ? `1.5px solid ${TOKENS.ink}` : `1px solid ${TOKENS.border}`,
        boxShadow: active ? "0 10px 32px rgba(20, 23, 34, 0.07)" : "none",
      }}
      aria-label={slide.title}
    >
      <header
        className="mb-4 flex items-center justify-between gap-3 border-b pb-2.5"
        style={{ borderColor: "rgba(20, 23, 34, 0.07)" }}
      >
        <button
          type="button"
          onClick={() => canSeek && onSeek(index)}
          disabled={!canSeek}
          className="flex min-w-0 items-center gap-2 text-left disabled:cursor-default"
        >
          <span
            className="inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider"
            style={{
              background: active ? TOKENS.ink : TOKENS.surfaceMuted,
              color: active ? TOKENS.card : TOKENS.inkMuted,
            }}
          >
            {t("board.frameLabel").replace("{n}", String(index + 1))}
          </span>
          <h2
            className="truncate text-sm font-semibold tracking-wide"
            style={{ fontFamily: FONT_DISPLAY, color: active ? TOKENS.ink : TOKENS.inkMuted }}
          >
            {slide.title}
          </h2>
        </button>
        {active && (
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: TOKENS.emerald }}
            aria-hidden
          />
        )}
      </header>
      {slide.illustration?.src && (
        <IllustrationSlot
          src={slide.illustration.src}
          subject={slide.illustration.subject}
          caption={slide.illustration.caption}
        />
      )}
      <SlotFlow
        plan={plan}
        onOpenPage={onOpenPage}
        onAnswer={onAnswer}
        onBlockAction={onBlockAction}
        autoScroll={false}
        stepProgress={isLiveStep ? stepProgress : 1}
        stepActions={currentStepActions}
        paused={paused}
        playbackRate={playbackRate}
        isLiveStep={isLiveStep}
        cardContainerRef={localCardRef}
        pencilRef={pencilRef}
        sketchSlideIllustration={active && stepIndex === 0 && Boolean(slide.illustration?.src)}
      />
      {active && <LivePencilCursor ref={pencilRef} paused={paused} />}
    </section>
  );
}

export function InfiniteBoard({
  boardMode = "lecture",
  onBoardModeChange,
}: {
  boardMode?: "interactive" | "lecture";
  onBoardModeChange?: (mode: "interactive" | "lecture") => void;
} = {}) {
  const p = usePlayer();
  const { ctx, slides, voice, caption, qa, actions } = p;
  const { t } = useLocale();

  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const topLeftRef = useRef<HTMLDivElement>(null);
  const topRightRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const frameWrapperRefs = useRef<Array<HTMLDivElement | null>>([]);
  const frameCardRefs = useRef<Array<HTMLElement | null>>([]);

  const panState = useRef<{ startX: number; startY: number; camX: number; camY: number } | null>(null);
  const spaceHeldRef = useRef(false);
  const spaceDraggedRef = useRef(false);
  const activeTouchesRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchStartMidRef = useRef<{ x: number; y: number; camX: number; camY: number } | null>(null);
  const activeStrokeId = useRef<string | null>(null);
  const lastEraserWorldRef = useRef<{ x: number; y: number } | null>(null);
  const strokeSeqRef = useRef(0);
  const calRectRef = useRef<SVGRectElement>(null);
  const camRef = useRef<Camera>({ x: 24, y: 56, zoom: 1 });

  const [activeTool, setActiveTool] = useState<BoardTool>("select");
  const [spacePanActive, setSpacePanActive] = useState(false);
  const [paperMode, setPaperMode] = useState(false);
  const [drawOpen, setDrawOpen] = useState(true);
  const [ink, setInk] = useState<InkColor>(TOKENS.ink);
  const [strokes, setStrokes] = useState<WorldStroke[]>([]);
  const [redoStrokes, setRedoStrokes] = useState<WorldStroke[]>([]);
  const strokesRef = useRef<WorldStroke[]>(strokes);
  const redoStrokesRef = useRef<WorldStroke[]>(redoStrokes);
  strokesRef.current = strokes;
  redoStrokesRef.current = redoStrokes;
  const [cam, setCam] = useState<Camera>({ x: 24, y: 56, zoom: 1 });
  camRef.current = cam;
  const [smoothCam, setSmoothCam] = useState(false);
  const [manualPan, setManualPan] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [tutorModalOpen, setTutorModalOpen] = useState(false);
  const [personaId, setPersonaId] = useState<TutorPersonaId>("lulu");
  const [eraserPos, setEraserPos] = useState<{ x: number; y: number; scale: number } | null>(null);

  useEffect(() => {
    setPersonaId(loadPrefs().tutorPersona);
  }, []);

  const activeSlide = ctx.pointer.slide_index;
  const canSeek = ctx.state === "TEACHING" || ctx.state === "COMPLETED";

  const measureSafeInsets = useCallback((): SafeInsets => {
    const vp = viewportRef.current;
    const minBottom = paperMode ? 76 : 160;
    if (!vp) return { top: 64, bottom: minBottom, side: 24 };
    const vpRect = vp.getBoundingClientRect();
    const vw = vp.clientWidth || vpRect.width || 800;

    let top = 12;
    for (const el of [topLeftRef.current, topRightRef.current]) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > vpRect.top) {
        top = Math.max(top, r.bottom - vpRect.top);
      }
    }
    top += 12;

    let bottom = 12;
    const bottomEl = bottomBarRef.current;
    if (bottomEl) {
      const r = bottomEl.getBoundingClientRect();
      if (r.height > 0 && r.top < vpRect.bottom) {
        bottom = Math.max(bottom, vpRect.bottom - r.top);
      }
    }
    // Always reserve explicit 160px bottom clearance in standard mode so the floating bar never covers content.
    bottom = Math.max(minBottom, bottom + 12);

    const side = vw < 520 ? 16 : 24;
    return { top, bottom, side };
  }, [paperMode]);

  const togglePaperMode = useCallback(() => {
    setPaperMode((prev) => {
      const next = !prev;
      if (next) {
        setActiveTool("pen");
        setDrawOpen(true);
      } else {
        setActiveTool("select");
      }
      return next;
    });
  }, []);

  const focusFrame = useCallback(
    (idx: number, opts?: { zoom?: number; smooth?: boolean }) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const vw = vp.clientWidth || 800;
      const vh = vp.clientHeight || 600;
      const insets = measureSafeInsets();
      const wrapper = frameWrapperRefs.current[idx];
      const card = frameCardRefs.current[idx];
      const frame = {
        left: wrapper ? wrapper.offsetLeft : idx * (FRAME_WIDTH + FRAME_GAP),
        top: wrapper ? wrapper.offsetTop : 0,
        width: card?.offsetWidth || FRAME_WIDTH,
        height: card?.offsetHeight || 500,
      };
      const next = computeCenteredCamera({ width: vw, height: vh }, frame, insets, opts?.zoom);
      setSmoothCam(opts?.smooth ?? true);
      setCam(next);
      setManualPan(false);
    },
    [measureSafeInsets],
  );

  const fitAll = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || slides.length === 0) return;
    const vw = vp.clientWidth || 800;
    const vh = vp.clientHeight || 600;
    const insets = measureSafeInsets();
    const extra = p.canExtend ? EXTEND_CARD_WIDTH + FRAME_GAP : 0;
    const totalW = slides.length * FRAME_WIDTH + Math.max(0, slides.length - 1) * FRAME_GAP + extra;
    let maxH = 500;
    for (let i = 0; i < slides.length; i++) {
      const h = frameCardRefs.current[i]?.offsetHeight ?? 0;
      if (h > maxH) maxH = h;
    }
    const next = computeFitAllCamera({ width: vw, height: vh }, { width: totalW, height: maxH }, insets);
    setSmoothCam(true);
    setCam(next);
    setManualPan(true);
  }, [slides.length, p.canExtend, measureSafeInsets]);

  const zoomAtCenter = useCallback((delta: number) => {
    const vp = viewportRef.current;
    const cx = (vp?.clientWidth || 800) / 2;
    const cy = (vp?.clientHeight || 600) / 2;
    setSmoothCam(false);
    setManualPan(true);
    setCam((prev) => {
      const nextZoom = clampBoardZoom(prev.zoom + delta);
      const ratio = nextZoom / prev.zoom;
      return {
        x: Math.round(cx - (cx - prev.x) * ratio),
        y: Math.round(cy - (cy - prev.y) * ratio),
        zoom: nextZoom,
      };
    });
  }, []);

  useEffect(() => {
    if (manualPan || activeStrokeId.current || panState.current) return;
    focusFrame(activeSlide, { smooth: true });
    const raf = window.requestAnimationFrame(() => {
      if (!manualPan && !activeStrokeId.current && !panState.current) {
        focusFrame(activeSlide, { smooth: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeSlide, manualPan, focusFrame]);

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handleResize = () => {
      if (!manualPan && !activeStrokeId.current && !panState.current) {
        focusFrame(activeSlide, { smooth: false });
      }
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(vp);
    window.addEventListener("resize", handleResize);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", handleResize);
    };
  }, [activeSlide, manualPan, focusFrame]);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === "undefined") return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => setCssFullscreen(false));
      return;
    }
    if (cssFullscreen) {
      setCssFullscreen(false);
      setFullscreen(false);
      return;
    }
    const el = containerRef.current;
    if (el && typeof el.requestFullscreen === "function") {
      el.requestFullscreen()
        .then(() => setFullscreen(true))
        .catch(() => {
          setCssFullscreen(true);
          setFullscreen(true);
        });
    } else {
      setCssFullscreen(true);
      setFullscreen(true);
    }
  }, [cssFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const nativeFs = !!document.fullscreenElement;
      setFullscreen(nativeFs || cssFullscreen);
    };
    const onCustomFs = () => toggleFullscreen();
    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("mymentora:toggle-fullscreen", onCustomFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("mymentora:toggle-fullscreen", onCustomFs);
    };
  }, [cssFullscreen, toggleFullscreen]);

  const pausable =
    !ctx.paused &&
    (ctx.state === "TEACHING" ||
      ctx.state === "HAND_RAISED_FINISHING_STEP" ||
      ctx.state === "ANSWERING_QA" ||
      ctx.state === "RESUMING");

  const handlePlayPauseResume = useCallback(() => {
    if (ctx.paused) {
      actions.resume();
    } else if (pausable) {
      actions.pause();
    } else {
      actions.resume();
    }
  }, [ctx.paused, pausable, actions]);

  const undoStroke = useCallback(() => {
    const cur = strokesRef.current;
    const last = cur[cur.length - 1];
    if (!last) return;
    setStrokes(cur.slice(0, -1));
    setRedoStrokes([...redoStrokesRef.current, last]);
  }, []);

  const redoStroke = useCallback(() => {
    const curRedo = redoStrokesRef.current;
    const last = curRedo[curRedo.length - 1];
    if (!last) return;
    setRedoStrokes(curRedo.slice(0, -1));
    setStrokes([...strokesRef.current, last]);
  }, []);

  const clearInk = useCallback(() => {
    setStrokes([]);
    setRedoStrokes([]);
  }, []);

  // Keyboard shortcuts (Spacebar tap=Play/Resume, hold+drag=Pan, V, H, P=Paper Mode, M, E, C, F, Ctrl+Z, Ctrl+Y).
  useEffect(() => {
    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(el.tagName));

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) {
          spaceHeldRef.current = true;
          spaceDraggedRef.current = false;
          setSpacePanActive(true);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redoStroke();
        else undoStroke();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redoStroke();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case "v":
          setActiveTool("select");
          break;
        case "h":
          setActiveTool("hand");
          break;
        case "p":
          togglePaperMode();
          break;
        case "m":
          setActiveTool("highlighter");
          setDrawOpen(true);
          break;
        case "e":
          setActiveTool("eraser");
          setDrawOpen(true);
          break;
        case "c":
          actions.openPen();
          break;
        case "f":
          toggleFullscreen();
          break;
        case "escape":
          if (cssFullscreen) {
            setCssFullscreen(false);
            setFullscreen(false);
          }
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        const wasHeld = spaceHeldRef.current;
        const wasDragged = spaceDraggedRef.current;
        spaceHeldRef.current = false;
        spaceDraggedRef.current = false;
        setSpacePanActive(false);
        panState.current = null;
        if (wasHeld && !wasDragged && !isEditable(e.target)) {
          handlePlayPauseResume();
        }
      }
    };

    const onWindowBlur = () => {
      spaceHeldRef.current = false;
      spaceDraggedRef.current = false;
      setSpacePanActive(false);
      panState.current = null;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [actions, toggleFullscreen, togglePaperMode, cssFullscreen, handlePlayPauseResume, undoStroke, redoStroke]);

  // Wheel pan + cursor-anchored Ctrl/Cmd zoom.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        setSmoothCam(false);
        setCam((prev) => {
          const nextZoom = clampBoardZoom(prev.zoom * (e.deltaY < 0 ? 1.1 : 0.9));
          const ratio = nextZoom / prev.zoom;
          return {
            x: cx - (cx - prev.x) * ratio,
            y: cy - (cy - prev.y) * ratio,
            zoom: nextZoom,
          };
        });
        setManualPan(true);
      } else if (Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        const dx = e.deltaX;
        const dy = e.deltaY;
        setSmoothCam(false);
        setCam((prev) => ({
          ...prev,
          x: prev.x - dx,
          y: prev.y - dy,
        }));
        setManualPan(true);
      }
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, []);

  const clientToInkPoint = useCallback(
    (clientX: number, clientY: number) => clientToInkPointFromRect(calRectRef.current, clientX, clientY),
    [],
  );

  const eraseSegment = useCallback(
    (ax: number, ay: number, bx: number, by: number, scale: number) => {
      const radius = ERASER_RADIUS_PX / Math.max(0.05, scale);
      setStrokes((prev) => prev.filter((s) => !strokeHitsEraser(s.points, ax, ay, bx, by, radius)));
    },
    [],
  );

  const onOverlayPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size >= 2) {
        // Two-finger touch pan without leaving Pen mode; discard any accidental 1-finger dot just started.
        const strokeJustStarted = activeStrokeId.current;
        if (strokeJustStarted && strokeJustStarted !== "erasing") {
          setStrokes((prev) => prev.filter((s) => s.id !== strokeJustStarted));
        }
        activeStrokeId.current = null;
        lastEraserWorldRef.current = null;
        const pts = [...activeTouchesRef.current.values()];
        const midX = (pts[0]!.x + pts[1]!.x) / 2;
        const midY = (pts[0]!.y + pts[1]!.y) / 2;
        pinchStartMidRef.current = { x: midX, y: midY, camX: camRef.current.x, camY: camRef.current.y };
        setSmoothCam(false);
        setManualPan(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    const isSpacePan = spaceHeldRef.current;
    const isPanning = activeTool === "hand" || e.button === 1 || isSpacePan;
    if (isPanning) {
      if (isSpacePan) spaceDraggedRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setSmoothCam(false);
      panState.current = { startX: e.clientX, startY: e.clientY, camX: camRef.current.x, camY: camRef.current.y };
      setManualPan(true);
      return;
    }
    if (activeTool === "pen" || activeTool === "highlighter") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = clientToInkPoint(e.clientX, e.clientY);
      if (!pt) return;
      const strokePt: StrokePoint = [pt.x, pt.y, e.pressure > 0 ? e.pressure : 0.5];
      const id = `s-${++strokeSeqRef.current}`;
      activeStrokeId.current = id;
      setRedoStrokes([]);
      setStrokes((prev) => [
        ...prev,
        {
          id,
          kind: activeTool,
          color: activeTool === "highlighter" ? TOKENS.marker : ink,
          points: [strokePt],
        },
      ]);
      return;
    }
    if (activeTool === "eraser") {
      e.currentTarget.setPointerCapture(e.pointerId);
      activeStrokeId.current = "erasing";
      const pt = clientToInkPoint(e.clientX, e.clientY);
      if (!pt) return;
      setEraserPos(pt);
      lastEraserWorldRef.current = { x: pt.x, y: pt.y };
      eraseSegment(pt.x, pt.y, pt.x, pt.y, pt.scale);
    }
  };

  const onOverlayPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pinch = pinchStartMidRef.current;
      if (pinch && activeTouchesRef.current.size >= 2) {
        const pts = [...activeTouchesRef.current.values()];
        const midX = (pts[0]!.x + pts[1]!.x) / 2;
        const midY = (pts[0]!.y + pts[1]!.y) / 2;
        const nextX = pinch.camX + (midX - pinch.x);
        const nextY = pinch.camY + (midY - pinch.y);
        setCam((prev) => ({ ...prev, x: nextX, y: nextY }));
        return;
      }
    }

    const pan = panState.current;
    if (pan) {
      if (spaceHeldRef.current) spaceDraggedRef.current = true;
      const nextX = pan.camX + (e.clientX - pan.startX);
      const nextY = pan.camY + (e.clientY - pan.startY);
      setCam((prev) => ({
        ...prev,
        x: nextX,
        y: nextY,
      }));
      return;
    }
    if (activeTool === "eraser") {
      const pt = clientToInkPoint(e.clientX, e.clientY);
      setEraserPos(pt);
      if (activeStrokeId.current === "erasing" && pt) {
        const prevPt = lastEraserWorldRef.current ?? pt;
        eraseSegment(prevPt.x, prevPt.y, pt.x, pt.y, pt.scale);
        lastEraserWorldRef.current = { x: pt.x, y: pt.y };
      }
      return;
    }
    if (!activeStrokeId.current) return;
    const pt = clientToInkPoint(e.clientX, e.clientY);
    if (!pt) return;
    const strokePt: StrokePoint = [pt.x, pt.y, e.pressure > 0 ? e.pressure : 0.5];
    const id = activeStrokeId.current;
    setStrokes((prev) =>
      prev.map((s) => (s.id === id ? { ...s, points: [...s.points, strokePt] } : s)),
    );
  };

  const onOverlayPointerUp = (e?: ReactPointerEvent<HTMLDivElement>) => {
    if (e && e.pointerType === "touch") {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        pinchStartMidRef.current = null;
      }
      if (activeTool === "eraser") {
        setEraserPos(null);
      }
    }
    if (e && e.pointerType !== "mouse" && activeTool === "eraser") {
      setEraserPos(null);
    }
    panState.current = null;
    activeStrokeId.current = null;
    lastEraserWorldRef.current = null;
  };

  const handleBlockAction = useCallback(
    (kind: BlockActionKind, label: string) => {
      const prefix =
        kind === "explain"
          ? "Explain this part:"
          : kind === "simpler"
            ? "Explain this in simpler terms:"
            : "Give a concrete example for:";
      actions.askOrCommand(`${prefix} ${label}`);
    },
    [actions],
  );

  const cycleSpeed = () => {
    const idx = SPEED_STEPS.findIndex((s) => Math.abs(s - voice.prefs.rate) < 0.05);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1;
    voice.setRate(next);
  };

  const isDrawingTool =
    activeTool === "pen" || activeTool === "highlighter" || activeTool === "eraser";
  const cursor =
    spacePanActive || activeTool === "hand" ? "grab" : isDrawingTool ? "crosshair" : "default";

  const step = ctx.pointer.step_index;
  const totalCanvasWidth = Math.max(
    FRAME_WIDTH + 200,
    slides.length * (FRAME_WIDTH + FRAME_GAP) + EXTEND_CARD_WIDTH + 160,
  );
  const { spoken, rest } = caption.text ? splitCaption(caption.text, caption.progress) : { spoken: "", rest: "" };

  return (
    <div
      ref={containerRef}
      className={
        cssFullscreen
          ? "fixed inset-0 z-50 flex flex-col overflow-hidden"
          : "relative flex h-full min-h-0 flex-col overflow-hidden"
      }
      style={{ backgroundColor: TOKENS.paper }}
    >
      {/* Top-Left Floating Pill: Back + Zoom */}
      <div
        ref={topLeftRef}
        data-capture-skip=""
        className="no-print absolute left-3 top-3 z-40 flex items-center gap-1.5"
      >
        <Link
          href="/new"
          aria-label={t("nav.newPage")}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-card text-ink shadow-sm transition hover:bg-paper"
          style={{ border: `1px solid ${TOKENS.border}` }}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Link>

        <div
          className="flex items-center gap-0.5 rounded-full bg-card px-2 py-1 text-xs font-semibold text-ink shadow-sm"
          style={{ border: `1px solid ${TOKENS.border}` }}
        >
          <button
            type="button"
            onClick={() => zoomAtCenter(-0.15)}
            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-paper"
            aria-label="Zoom out"
          >
            <Minus className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => focusFrame(activeSlide, { zoom: 1, smooth: true })}
            className="min-w-[3rem] rounded-full px-1.5 py-0.5 text-center tabular-nums hover:bg-paper"
            title={t("board.zoom.reset")}
          >
            {Math.round(cam.zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => zoomAtCenter(0.15)}
            className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-paper"
            aria-label="Zoom in"
          >
            <Plus className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            onClick={fitAll}
            className="hidden items-center gap-1 rounded-full px-2 py-0.5 text-ink-muted hover:bg-paper hover:text-ink sm:inline-flex"
            title={t("board.zoom.fitAll")}
          >
            <span>{t("board.zoom.fitAll")}</span>
          </button>
        </div>
      </div>

      {/* Top-Right Floating Pill: Paper Mode + API + Interactive/Lecture + Speed + Mute + Print + Voice + End Lesson */}
      <div
        ref={topRightRef}
        data-capture-skip=""
        className="no-print absolute right-3 top-3 z-40 flex items-center gap-1.5"
      >
        <button
          type="button"
          onClick={togglePaperMode}
          aria-pressed={paperMode}
          title={`${t("board.paperMode")} (P)`}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-xs transition"
          style={{
            background: paperMode ? TOKENS.ink : TOKENS.card,
            color: paperMode ? "#FFFFFF" : TOKENS.ink,
            border: "1.5px solid #141722",
          }}
        >
          <PenTool className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">
            {paperMode ? t("board.exitPaperMode") : t("board.paperMode")}
          </span>
        </button>

        <ApiProvidersButton compact />

        <div
          className="flex items-center gap-1 rounded-full bg-card p-1 text-xs font-semibold shadow-sm"
          style={{ border: `1px solid ${TOKENS.border}` }}
        >
          {onBoardModeChange && (
            <div className="hidden items-center rounded-full bg-paper p-0.5 sm:flex">
              <button
                type="button"
                onClick={() => onBoardModeChange("interactive")}
                className="rounded-full px-2.5 py-1 text-xs font-semibold transition"
                style={{
                  background: boardMode === "interactive" ? TOKENS.card : "transparent",
                  color: boardMode === "interactive" ? TOKENS.ink : TOKENS.inkMuted,
                }}
              >
                {t("board.mode.interactive")}
              </button>
              <button
                type="button"
                onClick={() => onBoardModeChange("lecture")}
                className="rounded-full px-2.5 py-1 text-xs font-semibold transition"
                style={{
                  background: boardMode === "lecture" ? TOKENS.card : "transparent",
                  color: boardMode === "lecture" ? TOKENS.ink : TOKENS.inkMuted,
                }}
              >
                {t("board.mode.lecture")}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={cycleSpeed}
            className="rounded-full px-2 py-1 tabular-nums text-ink hover:bg-paper"
            title={t("voice.speed")}
          >
            {voice.prefs.rate}x
          </button>

          <button
            type="button"
            onClick={voice.toggleMute}
            aria-label={voice.muted ? t("player.unmute") : t("player.mute")}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-paper"
            style={{ color: voice.muted ? TOKENS.coral : TOKENS.ink }}
          >
            {voice.muted ? <VolumeX className="size-3.5" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            aria-label={t("board.exportPrint")}
            title={t("board.exportPrint")}
            className="hidden h-7 w-7 items-center justify-center rounded-full text-ink hover:bg-paper sm:flex"
          >
            <Printer className="size-3.5" aria-hidden />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              aria-label={t("voice.settings")}
              className="flex h-7 w-7 items-center justify-center rounded-full text-ink hover:bg-paper"
            >
              <SlidersHorizontal className="size-3.5" aria-hidden />
            </button>
            {voiceMenuOpen && (
              <div
                className="absolute right-0 top-10 z-50 w-80 max-w-[90vw] rounded-2xl bg-card p-3 shadow-xl"
                style={{ border: `1px solid ${TOKENS.border}` }}
              >
                <VoiceModelPicker />
              </div>
            )}
          </div>
        </div>

        <Link
          href="/notebooks"
          className="rounded-full bg-card px-3.5 py-2 text-xs font-semibold text-ink shadow-sm transition hover:bg-paper"
          style={{ border: `1px solid ${TOKENS.border}` }}
        >
          {t("board.endLesson")}
        </Link>
      </div>

      {/* Airy Infinite White Dot-Grid Viewport */}
      <div
        ref={viewportRef}
        className="infinite-board-viewport relative z-0 min-h-0 flex-1 overflow-hidden select-none"
        style={{
          touchAction: activeTool === "select" ? "pan-x pan-y" : "none",
          backgroundColor: TOKENS.paper,
          backgroundImage: `radial-gradient(circle, ${TOKENS.dotGrid} 1.15px, transparent 1.15px)`,
          backgroundSize: `${TOKENS.dotSpacingPx * cam.zoom}px ${TOKENS.dotSpacingPx * cam.zoom}px`,
          backgroundPosition: `${cam.x}px ${cam.y}px`,
        }}
      >
        <div
          className="infinite-board-transform relative"
          style={{
            width: totalCanvasWidth,
            minHeight: 700,
            transformOrigin: "0 0",
            transform: `translate3d(${cam.x}px, ${cam.y}px, 0) scale(${cam.zoom})`,
            transition: smoothCam ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
            willChange: "transform",
          }}
        >
          <div className="flex items-start" style={{ gap: FRAME_GAP }}>
            {slides.map((s, idx) => {
              const isActive = idx === activeSlide;
              const sIdx = isActive
                ? step
                : idx < activeSlide
                  ? Math.max(0, s.steps.length - 1)
                  : 0;
              return (
                <div
                  key={`${s.title}-${idx}`}
                  ref={(el) => {
                    frameWrapperRefs.current[idx] = el;
                  }}
                  className="relative flex items-start"
                >
                  <FrameCard
                    slide={s}
                    index={idx}
                    active={isActive}
                    stepIndex={sIdx}
                    revealed={isActive ? p.revealed : undefined}
                    stepProgress={isActive ? p.stepProgress : 1}
                    isLiveStep={
                      isActive &&
                      (ctx.state === "TEACHING" ||
                        ctx.state === "HAND_RAISED_FINISHING_STEP" ||
                        ctx.state === "RESUMING")
                    }
                    paused={ctx.paused}
                    playbackRate={voice.prefs.rate}
                    canSeek={canSeek}
                    cardRef={(el) => {
                      frameCardRefs.current[idx] = el;
                    }}
                    onSeek={p.actions.seek}
                    onOpenPage={p.openPage}
                    onAnswer={p.actions.answerCheck}
                    onBlockAction={handleBlockAction}
                  />
                  {idx < slides.length - 1 && (
                    <div
                      aria-hidden
                      className="no-print pointer-events-none absolute top-28 border-t border-dashed"
                      style={{
                        left: FRAME_WIDTH + 8,
                        width: FRAME_GAP - 16,
                        borderColor: "rgba(20, 23, 34, 0.14)",
                      }}
                    />
                  )}
                </div>
              );
            })}

            {(p.canExtend || p.extending || p.extendError) && (
              <div
                data-capture-skip=""
                className="no-print flex shrink-0 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed p-6 text-center"
                style={{
                  width: EXTEND_CARD_WIDTH,
                  minHeight: 260,
                  borderColor: TOKENS.border,
                  background: "rgba(251, 248, 241, 0.92)",
                }}
              >
                <Sparkles className="size-6" style={{ color: TOKENS.emerald }} aria-hidden />
                <p className="font-display text-base font-semibold" style={{ color: TOKENS.ink }}>
                  {t("board.extendCardTitle")}
                </p>
                {p.extendError && (
                  <p className="text-xs" style={{ color: TOKENS.coral }}>
                    {t("player.extendError")}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void p.extendSlides()}
                  disabled={p.extending}
                  className="rounded-full px-4 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-55"
                  style={{ background: TOKENS.ink, color: "#FFFFFF" }}
                >
                  {p.extending ? t("player.extendingSlides") : t("board.extendCardBtn")}
                </button>
              </div>
            )}
          </div>

          {/* World-space student pen + highlighter strokes + calibration <rect> */}
          <svg
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 1,
              height: 1,
              overflow: "visible",
              pointerEvents: "none",
              zIndex: 30,
              margin: 0,
              padding: 0,
            }}
            aria-hidden
          >
            <rect
              ref={calRectRef}
              x={0}
              y={0}
              width={100}
              height={100}
              fill="none"
              stroke="none"
              pointerEvents="none"
            />
            {strokes.map((s) => {
              const pts =
                s.points.length === 1 && s.points[0]
                  ? [s.points[0], [s.points[0][0] + 0.1, s.points[0][1] + 0.1, s.points[0][2]] as StrokePoint]
                  : s.points;
              const d =
                s.kind === "highlighter"
                  ? outlineToPath(
                      getStroke(pts, {
                        size: 18,
                        thinning: 0.1,
                        smoothing: 0.6,
                        streamline: 0.5,
                        simulatePressure: true,
                      }),
                    )
                  : outlineToPath(
                      getStroke(pts, {
                        size: 4,
                        thinning: 0.55,
                        smoothing: 0.6,
                        streamline: 0.5,
                        simulatePressure: true,
                      }),
                    );
              return d ? (
                <path
                  key={s.id}
                  d={d}
                  fill={s.color}
                  opacity={s.kind === "highlighter" ? 0.42 : 0.94}
                />
              ) : null;
            })}
            {activeTool === "eraser" && eraserPos && (
              <circle
                cx={eraserPos.x}
                cy={eraserPos.y}
                r={ERASER_RADIUS_PX / Math.max(0.05, eraserPos.scale)}
                fill="rgba(217, 83, 79, 0.08)"
                stroke={TOKENS.coral}
                strokeWidth={1.5 / Math.max(0.05, eraserPos.scale)}
                pointerEvents="none"
              />
            )}
          </svg>
        </div>

        {/* Full-board transparent pointer capture layer (above board content, below z-40 floating UI) */}
        <div
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 25,
            touchAction: "none",
            pointerEvents: activeTool === "select" && !spacePanActive ? "none" : "auto",
            cursor,
          }}
          onPointerDown={onOverlayPointerDown}
          onPointerMove={onOverlayPointerMove}
          onPointerUp={onOverlayPointerUp}
          onPointerCancel={onOverlayPointerUp}
          onLostPointerCapture={onOverlayPointerUp}
          onPointerLeave={() => {
            if (activeStrokeId.current !== "erasing") {
              setEraserPos(null);
            }
          }}
        />
      </div>

      {/* Bottom-Left Floating Tutor Avatar (offset above Next.js dev badge) */}
      <button
        type="button"
        data-capture-skip=""
        onClick={() => setTutorModalOpen(true)}
        aria-label={t("tutor.pickTitle")}
        title={t("tutor.pickTitle")}
        className="no-print absolute bottom-16 left-4 z-40 flex items-center justify-center rounded-full bg-card p-1 shadow-md transition hover:scale-105"
        style={{ border: `1px solid ${TOKENS.border}` }}
      >
        <TutorAvatar id={personaId} size={40} />
      </button>

      {/* Centered Floating Caption & Input Bar (collapses into slim 1-line pill in Paper Mode) */}
      <div
        ref={bottomBarRef}
        data-capture-skip=""
        className="no-print pointer-events-none absolute bottom-4 left-1/2 z-40 flex w-[calc(100%-10rem)] max-w-[540px] -translate-x-1/2 flex-col items-center"
      >
        {paperMode ? (
          <div
            className="pointer-events-auto flex w-full max-w-[460px] items-center gap-2 rounded-full bg-card/95 px-2.5 py-1.5 shadow-md"
            style={{ border: "1.5px solid #141722" }}
          >
            <button
              type="button"
              onClick={handlePlayPauseResume}
              aria-label={pausable ? t("player.pause") : t("player.resumeBtn")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-paper text-ink transition hover:bg-border/60"
              style={{ border: `1px solid ${TOKENS.border}` }}
            >
              {pausable ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
            </button>
            <p className="min-w-0 flex-1 truncate text-xs text-ink-muted" aria-live="polite">
              <span className="font-medium text-ink">{spoken}</span>
              <span>{rest || (!caption.text ? t("board.paperMode") : "")}</span>
            </p>
            <button
              type="button"
              onClick={togglePaperMode}
              className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:bg-paper"
              style={{ border: `1px solid ${TOKENS.border}` }}
            >
              {t("board.exitPaperMode")}
            </button>
          </div>
        ) : (
          <div
            className="pointer-events-auto relative w-full rounded-3xl bg-card/95 px-4 pb-3 pt-5 shadow-lg"
            style={{ border: `1px solid ${TOKENS.border}` }}
          >
            <button
              type="button"
              onClick={handlePlayPauseResume}
              className="absolute -top-3.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-card px-3 py-1 text-[11px] font-semibold text-ink shadow-xs transition hover:bg-paper"
              style={{ border: `1px solid ${TOKENS.border}` }}
            >
              {pausable ? <Pause className="size-3" aria-hidden /> : <Play className="size-3" aria-hidden />}
              <span>{pausable ? t("player.pause") : t("player.resumeBtn")}</span>
            </button>

            {caption.text && (
              <p className="mb-2.5 text-center text-sm leading-snug" aria-live="polite">
                <span className="font-medium" style={{ color: TOKENS.ink }}>
                  {spoken}
                </span>
                <span style={{ color: TOKENS.inkMuted }}>{rest}</span>
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!qa.draft.trim()) return;
                actions.askOrCommand(qa.draft);
              }}
              className="flex items-center gap-2 rounded-full bg-paper px-2 py-1"
              style={{ border: `1px solid ${TOKENS.border}` }}
            >
              <VoiceCommandBadge />
              <input
                type="text"
                value={qa.draft}
                onChange={(e) => qa.setDraft(e.target.value)}
                placeholder={t("board.typeMessage")}
                className="min-w-0 flex-1 bg-transparent px-1 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
              />
              {qa.draft.trim().length > 0 && (
                <button
                  type="submit"
                  aria-label={t("qa.send")}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition hover:opacity-90"
                  style={{ background: TOKENS.ink, color: "#FFFFFF" }}
                >
                  <SendHorizontal className="size-3.5" aria-hidden />
                </button>
              )}
            </form>
          </div>
        )}
      </div>

      {/* Floating "Back to live" Pill near bottom-right when user manually pans/drags */}
      {manualPan && (
        <button
          type="button"
          data-capture-skip=""
          onClick={() => focusFrame(activeSlide, { smooth: true })}
          className="no-print absolute bottom-16 right-4 z-40 inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold shadow-md transition hover:scale-[1.02]"
          style={{ background: TOKENS.ink, color: "#FFFFFF" }}
        >
          <LocateFixed className="size-3.5" aria-hidden />
          <span>{t("board.backToLive")}</span>
        </button>
      )}

      {/* Bottom-Right Floating Controls: Raise Hand, Pen Rail Toggle, Fullscreen */}
      <div
        data-capture-skip=""
        className="no-print absolute bottom-4 right-4 z-40 flex items-center gap-2"
      >
        <RaiseHandButton state={ctx.state} onRaise={actions.raiseHand} compact />

        <button
          type="button"
          onClick={() => setDrawOpen((o) => !o)}
          aria-label={t("board.tool.pen")}
          aria-pressed={drawOpen}
          className="flex h-10 w-10 items-center justify-center rounded-full shadow-md transition"
          style={{
            background: drawOpen ? TOKENS.ink : TOKENS.card,
            color: drawOpen ? "#FFFFFF" : TOKENS.ink,
            border: `1px solid ${TOKENS.border}`,
          }}
        >
          <PenTool className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={fullscreen ? t("board.tool.exitFullscreen") : t("board.tool.fullscreen")}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-ink shadow-md transition hover:bg-paper"
          style={{ border: `1px solid ${TOKENS.border}` }}
        >
          {fullscreen ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
        </button>
      </div>

      <BoardToolDock
        open={drawOpen}
        tool={activeTool}
        onTool={setActiveTool}
        ink={ink}
        onInk={setInk}
        canUndo={strokes.length > 0}
        canRedo={redoStrokes.length > 0}
        onUndo={undoStroke}
        onRedo={redoStroke}
        onClearInk={clearInk}
        onCircleAsk={actions.openPen}
      />

      <TutorPickerModal
        open={tutorModalOpen}
        onClose={() => setTutorModalOpen(false)}
        selectedId={personaId}
        onSelect={(chosen) => {
          setPersonaId(chosen.id);
          voice.chooseTier("server");
          voice.setVoicePreset(chosen.preset);
        }}
        onPreview={(preset) => {
          voice.chooseTier("server");
          voice.setVoicePreset(preset);
          void voice.previewVoice();
        }}
      />
    </div>
  );
}
