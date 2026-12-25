// ---- Path: apps/web/src/components/composer/Composer.tsx ----
"use client";

import {
  CreateLessonFieldsSchema,
  LIMITS,
  validateCreateLessonSource,
  type ExtractedDocument,
  type Mode,
} from "@tutor/shared";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Check,
  FileText,
  Image as ImageIcon,
  Keyboard,
  Loader2,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useRipple } from "@/components/ripple/WaterRippleProvider";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useComposerVoice } from "@/hooks/useComposerVoice";
import {
  createLesson,
  getCapabilities,
  type CreateLessonStage,
} from "@/lib/api-client";
import { playUiSound } from "@/lib/audio/ui-sounds";
import { mapApiError, mapAuthDiagnostic, type MappedApiError } from "@/lib/errors/map-api-error";
import { buildDemoHref } from "@/lib/routes/lesson-route";
import { extractStudyFileInBrowser } from "@/lib/files/extract-client";
import { listCachedStudyDocuments, type CachedStudyDocument } from "@/lib/storage/file-cache";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import type { StringKey } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils/cn";
import { formatBytes } from "@/lib/utils/format";
import { SketchPad, type SketchPadHandle } from "./SketchPad";

type InputTab = "type" | "write" | "voice";
type LessonLang = "en" | "bn";

const MODES: ReadonlyArray<{ value: Mode; label: StringKey; desc: StringKey }> = [
  { value: "topic_explainer", label: "mode.topic_explainer.label", desc: "mode.topic_explainer.desc" },
  { value: "socratic_helper", label: "mode.socratic_helper.label", desc: "mode.socratic_helper.desc" },
  { value: "exam_prep", label: "mode.exam_prep.label", desc: "mode.exam_prep.desc" },
];

const ACCEPTED_STUDY_EXT = /\.(pdf|txt|docx|pptx|png|jpe?g|webp)$/i;
const ACCEPTED_STUDY_MIMES = new Set([
  "application/pdf",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

function checkStudyFile(f: File): StringKey | null {
  const nameOk = ACCEPTED_STUDY_EXT.test(f.name);
  const typeOk = ACCEPTED_STUDY_MIMES.has(f.type.toLowerCase());
  if (!nameOk && !typeOk) return "new.error.unsupportedFile";
  if (f.size === 0) return "new.error.emptyFile";
  if (f.size > LIMITS.STUDY_FILE_MAX_BYTES) return "new.error.fileTooLarge15";
  return null;
}

function isImageFile(f: File): boolean {
  return f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name);
}

export function Composer() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { trigger: triggerRipple } = useRipple();
  const { locale, t } = useLocale();
  const { sessionReady, authErrorStatus, authErrorCode, authErrorMessage, retrySession } = useAuthSession();

  const [tab, setTab] = useState<InputTab>("type");
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [cachedDocs, setCachedDocs] = useState<CachedStudyDocument[]>([]);
  const [selectedCachedDoc, setSelectedCachedDoc] = useState<CachedStudyDocument | null>(null);
  const [parseStatus, setParseStatus] = useState<string | null>(null);
  const [sketchBytes, setSketchBytes] = useState<number | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [mode, setMode] = useState<Mode>("topic_explainer");
  const [targetSlides, setTargetSlides] = useState<number>(6);
  const [language, setLanguage] = useState<LessonLang>(locale === "bn" ? "bn" : "en");
  const [illustrations, setIllustrations] = useState(false);
  const [illustrationsAvailable, setIllustrationsAvailable] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadStage, setUploadStage] = useState<CreateLessonStage | null>(null);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [authNoticeDismissed, setAuthNoticeDismissed] = useState(false);
  const [errorObj, setErrorObj] = useState<unknown>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sketchRef = useRef<SketchPadHandle | null>(null);

  // Sync composer lesson language when top-bar EN | বাংলা switches.
  useEffect(() => {
    setLanguage(locale === "bn" ? "bn" : "en");
  }, [locale]);

  // Auto-grow textarea height smoothly while keeping layout compact.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || tab !== "type") return;
    el.style.height = "auto";
    el.style.height = `${Math.min(220, Math.max(96, el.scrollHeight))}px`;
  }, [prompt, tab]);

  useEffect(() => {
    let active = true;
    void listCachedStudyDocuments(4).then((docs) => {
      if (active) setCachedDocs(docs);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    let active = true;
    void getCapabilities()
      .then((c) => {
        if (active) setIllustrationsAvailable(c.illustrationsEnabled);
      })
      .catch(() => {
        if (active) setIllustrationsAvailable(false);
      });
    return () => {
      active = false;
    };
  }, [sessionReady]);

  const voice = useComposerVoice({
    language,
    onTranscript: useCallback((text: string) => {
      setErrorObj(null);
      setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    }, []),
    onError: useCallback((key: string) => {
      setErrorObj(key);
    }, []),
  });

  const switchTab = (next: InputTab) => {
    if (next !== "voice" && voice.state !== "idle") {
      voice.cancel();
    }
    playUiSound("click", { fromUserGesture: true });
    setErrorObj(null);
    setTab(next);
  };

  const acceptFile = (f: File | undefined) => {
    if (!f) return;
    setErrorObj(null);
    const problem = checkStudyFile(f);
    if (problem) {
      setErrorObj(problem);
      return;
    }
    setFile(f);
    setSelectedCachedDoc(null);
    playUiSound("pop", { fromUserGesture: true });
  };

  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    acceptFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const onDropCard = (e: DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDragging(false);
    acceptFile(e.dataTransfer.files[0]);
  };

  const submitLesson = useCallback(async () => {
    if (submitting) return;
    playUiSound("click", { fromUserGesture: true });
    setErrorObj(null);

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setErrorObj("error.offline");
      return;
    }

    if (voice.state === "listening") {
      voice.stop();
      return;
    }

    let sketchPrompt: string | undefined;
    if (tab === "write" && sketchRef.current?.hasStrokes()) {
      const webp = await sketchRef.current.exportWebp(1024);
      if (webp) {
        setSketchBytes(webp.size);
      }
      if (!prompt.trim()) {
        sketchPrompt = t("new.write.savedPrompt");
      }
    }

    let extractedDoc: ExtractedDocument | undefined;
    let uploadFile: File | null = file;

    if (selectedCachedDoc && !file) {
      extractedDoc = {
        fileName: selectedCachedDoc.fileName,
        pageCount: selectedCachedDoc.pageCount,
        text: selectedCachedDoc.extractedText,
        chunks: selectedCachedDoc.chunks.slice(0, 60),
      };
    } else if (file && !isImageFile(file)) {
      setSubmitting(true);
      setParseStatus("Reading file in browser...");
      const parsed = await extractStudyFileInBrowser(file, (msg) => setParseStatus(msg));
      setParseStatus(null);
      if (parsed && parsed.chunks.length > 0 && !parsed.needsServerOcr) {
        extractedDoc = {
          fileName: parsed.fileName,
          pageCount: parsed.pageCount,
          text: parsed.extractedText,
          chunks: parsed.chunks.slice(0, 60),
        };
        uploadFile = null; // zero Render Free PDF RAM path
        void listCachedStudyDocuments(4).then((docs) => setCachedDocs(docs));
      }
    }

    const effectivePrompt = (
      prompt.trim() ||
      sketchPrompt ||
      (uploadFile || extractedDoc ? t("new.file.defaultPrompt") : "")
    ).trim();
    const fields = CreateLessonFieldsSchema.safeParse({
      mode,
      language,
      illustrations,
      target_slides: targetSlides,
      ...(effectivePrompt ? { prompt: effectivePrompt } : {}),
      ...(extractedDoc ? { extracted_document: extractedDoc } : {}),
    });
    if (!fields.success) {
      setErrorObj("new.error.invalid");
      setSubmitting(false);
      return;
    }
    if (validateCreateLessonSource(fields.data, uploadFile !== null) !== null) {
      setErrorObj("new.error.needSource");
      setSubmitting(false);
      return;
    }

    setSubmitting(true);
    setUploadStage(uploadFile ? "uploading" : "preparing");
    setUploadPercent(uploadFile ? 0 : 40);
    try {
      const res = await createLesson(fields.data, uploadFile, undefined, (stage, percent) => {
        setUploadStage(stage);
        setUploadPercent(percent);
      });
      setPrompt("");
      setFile(null);
      setSelectedCachedDoc(null);
      setSketchBytes(null);
      setStrokeCount(0);
      setParseStatus(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      triggerRipple({ reason: "lesson_start" });
      router.push(`/lesson/${res.lesson_id}`);
    } catch (err) {
      // Preserve user's prompt, attached file, and selected settings on error.
      setErrorObj(err);
      setUploadStage(null);
      setUploadPercent(0);
      setParseStatus(null);
      setSubmitting(false);
    }
  }, [submitting, voice, tab, prompt, mode, targetSlides, language, illustrations, file, selectedCachedDoc, t, triggerRipple, router]);

  const onFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitLesson();
  };

  const onTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitLesson();
    }
  };

  const mappedError: MappedApiError | null =
    errorObj !== null
      ? mapApiError(errorObj, locale, { authErrorStatus, authErrorCode, authErrorMessage })
      : null;

  const authNotice: MappedApiError | null =
    errorObj === null && authErrorStatus !== null && !authNoticeDismissed
      ? mapAuthDiagnostic(authErrorStatus, locale, authErrorCode, authErrorMessage)
      : null;

  const hasTypedOrAttached =
    prompt.trim().length > 0 || file !== null || selectedCachedDoc !== null || (tab === "write" && strokeCount > 0);
  const illustrationTitle =
    illustrationsAvailable === false ? t("new.illustrations.unavailable") : t("new.illustrations.available");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      {/* Unified Claude-style white composer card on warm dot-grid paper */}
      <form
        onSubmit={onFormSubmit}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDropCard}
        noValidate
        className={cn(
          "relative overflow-hidden rounded-2xl border-[1.5px] border-ink bg-card transition-shadow duration-200",
          "shadow-[0_6px_24px_rgba(20,23,34,0.06)] focus-within:shadow-[0_10px_32px_rgba(20,23,34,0.11)]",
          dragging && "ring-2 ring-coral",
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.txt,.docx,.pptx,.png,.jpg,.jpeg,.webp,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,image/png,image/jpeg,image/webp"
          onChange={onPickFile}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />

        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-paper/90">
            <p className="rounded-full border-[1.5px] border-dashed border-coral bg-card px-5 py-2.5 text-sm font-bold text-coral">
              {t("new.drop.active")}
            </p>
          </div>
        )}

        {/* Top Strip inside card: Type | Write | Voice (left) + Teaching mode (right) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 px-4 py-2.5">
          <div
            role="tablist"
            aria-label={t("new.composer.modesLabel")}
            className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-paper p-0.5"
          >
            {(
              [
                { id: "type", labelKey: "workspace.mode.type", Icon: Keyboard },
                { id: "write", labelKey: "workspace.mode.write", Icon: Pencil },
                { id: "voice", labelKey: "workspace.mode.voice", Icon: Mic },
              ] as const
            ).map(({ id, labelKey, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => switchTab(id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                  tab === id ? "bg-ink text-paper" : "text-ink-muted hover:text-ink",
                )}
              >
                <Icon aria-hidden="true" className="size-3.5" />
                <span>{t(labelKey)}</span>
              </button>
            ))}
          </div>

          <div
            role="radiogroup"
            aria-label={t("new.composer.pedagogyLabel")}
            className="flex flex-wrap items-center gap-1"
          >
            {MODES.map((m) => {
              const active = mode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={t(m.desc)}
                  onClick={() => {
                    playUiSound("click", { fromUserGesture: true });
                    setMode(m.value);
                  }}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border border-ink/30 bg-marker text-ink"
                      : "border border-transparent text-ink-muted hover:bg-paper hover:text-ink",
                  )}
                >
                  {t(m.label)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Middle Zone: attachment chips + animated Type / Write / Voice surface */}
        <div className="px-4 py-3">
          {(file || selectedCachedDoc || sketchBytes !== null || parseStatus || cachedDocs.length > 0) && (
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              {selectedCachedDoc && !file && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald/40 bg-paper px-3 py-1 text-xs font-semibold text-ink">
                  <FileText aria-hidden="true" className="size-3.5 text-emerald" />
                  <span className="max-w-[220px] truncate">{selectedCachedDoc.fileName}</span>
                  <span className="text-ink-muted">· {selectedCachedDoc.pageCount}p cached</span>
                  <button
                    type="button"
                    onClick={() => setSelectedCachedDoc(null)}
                    aria-label={t("new.drop.remove")}
                    className="ml-0.5 rounded-full p-0.5 text-ink-muted hover:bg-card hover:text-ink"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </span>
              )}
              {parseStatus && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-paper px-3 py-1 text-xs font-medium text-ink-muted">
                  <Loader2 aria-hidden="true" className="size-3 animate-spin" />
                  <span>{parseStatus}</span>
                </span>
              )}
              {!file && !selectedCachedDoc && cachedDocs.length > 0 && cachedDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setSelectedCachedDoc(doc);
                    setErrorObj(null);
                    playUiSound("pop", { fromUserGesture: true });
                  }}
                  title={`${doc.fileName} (${doc.pageCount}p cached)`}
                  className="inline-flex max-w-[180px] items-center gap-1 rounded-full border border-ink/15 bg-[#EFE7D8] px-2.5 py-0.5 text-[11px] font-medium text-ink transition hover:border-ink/40"
                >
                  <FileText aria-hidden="true" className="size-3 shrink-0 text-emerald" />
                  <span className="truncate">{doc.fileName}</span>
                </button>
              ))}
              {file && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-semibold text-ink">
                  {isImageFile(file) ? (
                    <ImageIcon aria-hidden="true" className="size-3.5 text-emerald" />
                  ) : (
                    <FileText aria-hidden="true" className="size-3.5 text-emerald" />
                  )}
                  <span className="max-w-[220px] truncate">{file.name}</span>
                  <span className="text-ink-muted">· {formatBytes(file.size)}</span>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    aria-label={t("new.drop.remove")}
                    className="ml-0.5 rounded-full p-0.5 text-ink-muted hover:bg-card hover:text-ink"
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </span>
              )}
              {sketchBytes !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-semibold text-ink">
                  <Check aria-hidden="true" className="size-3.5 text-emerald" />
                  <span>
                    {t("new.write.sketchBadge")} ({formatBytes(sketchBytes)})
                  </span>
                </span>
              )}
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {tab === "type" && (
              <motion.div
                key="type"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
                <label htmlFor="composer-prompt" className="sr-only">
                  {t("new.prompt.label")}
                </label>
                <textarea
                  ref={textareaRef}
                  id="composer-prompt"
                  value={prompt}
                  onChange={(e) => {
                    setErrorObj(null);
                    setPrompt(e.target.value);
                  }}
                  onKeyDown={onTextareaKeyDown}
                  maxLength={LIMITS.PROMPT_MAX}
                  rows={3}
                  placeholder={t("new.prompt.placeholder")}
                  className="min-h-[96px] w-full resize-none bg-transparent text-base leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none sm:text-[17px]"
                />
              </motion.div>
            )}

            {tab === "write" && (
              <motion.div
                key="write"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="space-y-2"
              >
                <SketchPad
                  ref={sketchRef}
                  onStrokeChange={(n) => {
                    setErrorObj(null);
                    setStrokeCount(n);
                  }}
                />
              </motion.div>
            )}

            {tab === "voice" && (
              <motion.div
                key="voice"
                initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="flex flex-col items-center gap-3 rounded-xl border border-ink/15 bg-paper/60 px-4 py-4"
              >
                <div className="relative flex items-center justify-center">
                  {voice.state === "listening" && !reduceMotion && (
                    <motion.span
                      aria-hidden="true"
                      className="absolute size-14 rounded-full border-2 border-coral"
                      initial={{ scale: 1, opacity: 0.6 }}
                      animate={{ scale: 1.5, opacity: 0 }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: "easeOut" }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (voice.state === "listening") voice.stop();
                      else if (voice.state === "idle") void voice.start();
                    }}
                    disabled={voice.state === "transcribing"}
                    aria-label={t("new.voice.micLabel")}
                    className={cn(
                      "relative z-10 inline-flex size-14 items-center justify-center rounded-full border-[1.5px] border-ink transition-transform active:scale-95 disabled:opacity-60",
                      voice.state === "listening" ? "bg-coral text-white" : "bg-card text-ink hover:bg-paper",
                    )}
                  >
                    {voice.state === "transcribing" ? (
                      <Loader2 aria-hidden="true" className="size-6 animate-spin" />
                    ) : voice.state === "listening" ? (
                      <Square aria-hidden="true" className="size-5 fill-current" />
                    ) : (
                      <Mic aria-hidden="true" className="size-6" />
                    )}
                  </button>
                </div>

                <div className="flex flex-col items-center gap-1 text-center">
                  <p className="text-xs font-semibold text-ink-muted" role="status" aria-live="polite">
                    {voice.state === "listening"
                      ? t("new.voice.listening")
                      : voice.state === "transcribing"
                        ? t("new.voice.transcribing")
                        : t("new.voice.tapToSpeak")}
                  </p>
                  {voice.state === "listening" && (
                    <button
                      type="button"
                      onClick={voice.stop}
                      className="text-xs font-bold text-coral underline-offset-2 hover:underline"
                    >
                      {t("new.voice.stopAndReview")}
                    </button>
                  )}
                </div>

                {(voice.interim || prompt) && (
                  <textarea
                    value={voice.interim || prompt}
                    readOnly={voice.state === "listening"}
                    onChange={(e) => {
                      setErrorObj(null);
                      setPrompt(e.target.value);
                    }}
                    onKeyDown={onTextareaKeyDown}
                    rows={2}
                    maxLength={LIMITS.PROMPT_MAX}
                    placeholder={t("new.voice.placeholder")}
                    className="w-full resize-none rounded-xl border border-ink/15 bg-card p-3 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none"
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Crisp 3-stage upload/ingestion progress indicator (Uploading → Reading → Preparing lesson) */}
        {submitting && uploadStage && (
          <div
            role="status"
            aria-live="polite"
            aria-label={t("new.progress.label")}
            className="border-t border-ink/10 bg-paper/75 px-4 py-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              {(
                [
                  { key: "uploading", labelKey: "new.progress.uploading" },
                  { key: "reading", labelKey: "new.progress.reading" },
                  { key: "preparing", labelKey: "new.progress.preparing" },
                ] as const
              ).map((step, idx, arr) => {
                const order: Record<CreateLessonStage, number> = {
                  uploading: 0,
                  reading: 1,
                  preparing: 2,
                };
                const currentIdx = order[uploadStage];
                const done = idx < currentIdx;
                const active = idx === currentIdx;
                return (
                  <div key={step.key} className="flex flex-1 items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        "inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold",
                        done
                          ? "border-emerald bg-emerald text-white"
                          : active
                            ? "border-ink bg-ink text-paper"
                            : "border-ink/20 bg-card text-ink-muted",
                      )}
                    >
                      {done ? (
                        <Check aria-hidden="true" className="size-3" />
                      ) : active ? (
                        <Loader2
                          aria-hidden="true"
                          className={cn("size-3", !reduceMotion && "animate-spin")}
                        />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span
                      className={cn(
                        "truncate",
                        done ? "text-emerald" : active ? "text-ink" : "text-ink-muted",
                      )}
                    >
                      {t(step.labelKey)}
                      {active && step.key === "uploading" && uploadPercent > 0
                        ? ` ${uploadPercent}%`
                        : ""}
                    </span>
                    {idx < arr.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "hidden h-px flex-1 sm:block",
                          done ? "bg-emerald" : "bg-ink/15",
                        )}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-border">
              <div
                className="h-full origin-left rounded-full bg-emerald"
                style={{
                  transform: `scaleX(${
                    uploadStage === "uploading"
                      ? Math.max(0.08, (uploadPercent / 100) * 0.35)
                      : uploadStage === "reading"
                        ? 0.68
                        : 0.96
                  })`,
                  transition: reduceMotion ? "none" : "transform 220ms ease-out",
                }}
              />
            </div>
          </div>
        )}

        {/* Bottom Claude-style toolbar inside card */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label={t("new.attach.menuAria")}
              title={t("new.attach.title")}
              className="inline-flex size-8 items-center justify-center rounded-full border border-ink/20 bg-paper text-ink transition-colors hover:bg-card"
            >
              <Plus aria-hidden="true" className="size-4" />
            </button>

            <button
              type="button"
              aria-pressed={illustrations}
              onClick={() => setIllustrations((v) => !v)}
              title={illustrationTitle}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
                illustrations
                  ? "border-coral bg-coral/10 text-coral"
                  : "border-ink/15 bg-paper text-ink-muted hover:text-ink",
              )}
            >
              <Sparkles aria-hidden="true" className="size-3.5" />
              <span>{t("new.illustrations.short")}</span>
            </button>

            <div
              role="radiogroup"
              aria-label={t("new.lang.label")}
              className="inline-flex items-center gap-0.5 rounded-full border border-ink/15 bg-paper p-0.5"
            >
              {(["en", "bn"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={language === code}
                  onClick={() => {
                    setErrorObj(null);
                    setLanguage(code);
                  }}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors",
                    language === code ? "bg-ink text-paper" : "text-ink-muted hover:text-ink",
                  )}
                >
                  {code === "en" ? t("landing.lang.en") : t("landing.lang.bn")}
                </button>
              ))}
            </div>

            <div
              role="radiogroup"
              aria-label={t("new.length.label")}
              className="inline-flex items-center gap-0.5 rounded-full border border-ink/15 bg-paper p-0.5"
            >
              {(
                [
                  { count: 4, labelKey: "new.length.quick" },
                  { count: 6, labelKey: "new.length.standard" },
                  { count: 10, labelKey: "new.length.deep" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.count}
                  type="button"
                  role="radio"
                  aria-checked={targetSlides === opt.count}
                  onClick={() => setTargetSlides(opt.count)}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                    targetSlides === opt.count ? "bg-ink text-paper" : "text-ink-muted hover:text-ink",
                  )}
                >
                  {t(opt.labelKey)}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || (!hasTypedOrAttached && voice.state !== "listening")}
            className="inline-flex items-center gap-1.5 rounded-full border-b-[2px] border-[#B93F27] bg-coral px-4 py-2 text-sm font-bold text-white shadow-xs transition-transform hover:-translate-y-0.5 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                <span>{t("new.submitting")}</span>
              </>
            ) : (
              <>
                <span>{t("new.submit")}</span>
                <ArrowRight aria-hidden="true" className="size-4" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Explicit submission error banner */}
      {mappedError && (
        <ErrorBanner
          error={mappedError}
          onRetrySession={
            mappedError.showRetrySession
              ? () => {
                  void retrySession().then((ok) => {
                    if (ok) {
                      setErrorObj(null);
                      setAuthNoticeDismissed(true);
                    }
                  });
                }
              : undefined
          }
          onRetry={
            mappedError.retryable && !mappedError.showRetrySession
              ? () => void submitLesson()
              : undefined
          }
          onTrySample={() => router.push(buildDemoHref("fractions-adding"))}
        />
      )}

      {/* Calm, dismissible warm-paper notice when guest session isn't active — never blocks the 15 demos */}
      {authNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DFD5C3] bg-[#F6F0E4] px-4 py-2.5 text-xs text-[#5D616E]"
        >
          <p className="min-w-0 flex-1">{authNotice.message}</p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void retrySession().then((ok) => {
                  if (ok) setAuthNoticeDismissed(true);
                });
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[#DFD5C3] bg-[#FBF8F1] px-2.5 py-1 text-[11px] font-semibold text-[#141722] transition-colors hover:bg-[#EFE7D8]"
            >
              <RefreshCw aria-hidden="true" className="size-3" />
              <span>{t("error.authActionRetry")}</span>
            </button>
            <button
              type="button"
              onClick={() => setAuthNoticeDismissed(true)}
              aria-label={t("error.authDismiss")}
              className="inline-flex size-6 items-center justify-center rounded-full text-[#5D616E] transition-colors hover:bg-[#FBF8F1] hover:text-[#141722]"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
