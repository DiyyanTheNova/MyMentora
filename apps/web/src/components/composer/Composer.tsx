// ---- Path: apps/web/src/components/composer/Composer.tsx ----
"use client";

import {
  CreateLessonFieldsSchema,
  LIMITS,
  validateCreateLessonSource,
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
import { compressImageToWebp, createLesson, errorKeyFor, getCapabilities, startDemo } from "@/lib/api-client";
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

const DEMO_CARDS: ReadonlyArray<{
  key: string;
  mode: Mode;
  promptKey: StringKey;
  tagKey: StringKey;
}> = [
  {
    key: "fractions",
    mode: "topic_explainer",
    promptKey: "workspace.starter.fractions.prompt",
    tagKey: "workspace.starter.fractions.tag",
  },
  {
    key: "equations",
    mode: "socratic_helper",
    promptKey: "workspace.starter.equations.prompt",
    tagKey: "workspace.starter.equations.tag",
  },
  {
    key: "science",
    mode: "topic_explainer",
    promptKey: "workspace.starter.science.prompt",
    tagKey: "workspace.starter.science.tag",
  },
  {
    key: "geometry",
    mode: "exam_prep",
    promptKey: "workspace.starter.geometry.prompt",
    tagKey: "workspace.starter.geometry.tag",
  },
];

function checkPdf(f: File): StringKey | null {
  const nameOk = f.name.toLowerCase().endsWith(".pdf");
  const typeOk = f.type === "application/pdf";
  if (!nameOk && !typeOk) return "new.error.notPdf";
  if (f.size === 0) return "new.error.emptyFile";
  if (f.size > LIMITS.PDF_MAX_BYTES) return "new.error.tooLarge";
  return null;
}

export function Composer() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const { trigger: triggerRipple } = useRipple();
  const { locale, t, tr } = useLocale();
  useAuthSession();

  const [tab, setTab] = useState<InputTab>("type");
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [photoBytes, setPhotoBytes] = useState<number | null>(null);
  const [sketchBytes, setSketchBytes] = useState<number | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const [mode, setMode] = useState<Mode>("topic_explainer");
  const [targetSlides, setTargetSlides] = useState<number>(6);
  const [language, setLanguage] = useState<LessonLang>(locale === "bn" ? "bn" : "en");
  const [illustrations, setIllustrations] = useState(false);
  const [illustrationsAvailable, setIllustrationsAvailable] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [launchingDemo, setLaunchingDemo] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);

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
  }, []);

  const voice = useComposerVoice({
    language,
    onTranscript: useCallback((text: string) => {
      setErrorKey(null);
      setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    }, []),
    onError: useCallback((key: string) => {
      setErrorKey(key);
    }, []),
  });

  const switchTab = (next: InputTab) => {
    if (next !== "voice" && voice.state !== "idle") {
      voice.cancel();
    }
    setErrorKey(null);
    setTab(next);
  };

  const acceptFile = (f: File | undefined) => {
    if (!f) return;
    setErrorKey(null);
    if (f.type.startsWith("image/")) {
      void compressImageToWebp(f, 1024)
        .then((webp) => setPhotoBytes(webp.size))
        .catch(() => setErrorKey("new.error.invalid"));
      return;
    }
    const problem = checkPdf(f);
    if (problem) {
      setErrorKey(problem);
      return;
    }
    setFile(f);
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
    if (submitting || launchingDemo) return;
    setErrorKey(null);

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

    const effectivePrompt = (prompt.trim() || sketchPrompt || "").trim();
    const fields = CreateLessonFieldsSchema.safeParse({
      mode,
      language,
      illustrations,
      target_slides: targetSlides,
      ...(effectivePrompt ? { prompt: effectivePrompt } : {}),
    });
    if (!fields.success) {
      setErrorKey("new.error.invalid");
      return;
    }
    if (validateCreateLessonSource(fields.data, file !== null) !== null) {
      setErrorKey("new.error.needSource");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createLesson(fields.data, file);
      setPrompt("");
      setFile(null);
      setPhotoBytes(null);
      setSketchBytes(null);
      setStrokeCount(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      triggerRipple({ reason: "lesson_start" });
      router.push(`/lesson/${res.lesson_id}`);
    } catch (err) {
      setErrorKey(errorKeyFor(err));
      setSubmitting(false);
    }
  }, [submitting, launchingDemo, voice, tab, prompt, mode, targetSlides, language, illustrations, file, t, triggerRipple, router]);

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

  const launchDemo = async (demo: { key: string; mode: Mode }) => {
    if (launchingDemo || submitting) return;
    setErrorKey(null);
    setLaunchingDemo(demo.key);
    try {
      const res = await startDemo(demo.mode, language);
      triggerRipple({ reason: "lesson_start" });
      router.push(`/lesson/${res.lesson_id}`);
    } catch {
      // Seamless local golden fixture fallback so saved demos always work offline or unauthenticated.
      triggerRipple({ reason: "lesson_start" });
      router.push(`/lesson/${demo.mode}?lang=${language}&sample=${encodeURIComponent(demo.key)}`);
    } finally {
      setLaunchingDemo(null);
    }
  };

  const hasTypedOrAttached =
    prompt.trim().length > 0 || file !== null || (tab === "write" && strokeCount > 0);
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
          accept="application/pdf,.pdf,image/*"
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
                  onClick={() => setMode(m.value)}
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
          {(file || photoBytes !== null || sketchBytes !== null) && (
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              {file && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-semibold text-ink">
                  <FileText aria-hidden="true" className="size-3.5 text-emerald" />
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
              {photoBytes !== null && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald/40 bg-paper px-3 py-1 text-xs font-semibold text-emerald">
                  <ImageIcon aria-hidden="true" className="size-3.5" />
                  <span>
                    {t("new.photo.compressed")} ({formatBytes(photoBytes)})
                  </span>
                  <button
                    type="button"
                    onClick={() => setPhotoBytes(null)}
                    aria-label={t("new.photo.remove")}
                    className="ml-0.5 rounded-full p-0.5 hover:bg-card"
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
                    setErrorKey(null);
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
                    setErrorKey(null);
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
                      setErrorKey(null);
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
                    setErrorKey(null);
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

      {/* Clean localized error banner + 1-click Sample Lesson recovery */}
      {errorKey && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-coral/40 bg-card px-4 py-3 text-sm text-ink shadow-xs"
        >
          <span className="font-medium text-coral">{tr(errorKey)}</span>
          <button
            type="button"
            onClick={() => void launchDemo({ key: "fractions", mode })}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-bold text-ink transition-colors hover:bg-marker/50"
          >
            <span>{t("new.demos.openSample")}</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      )}

      {/* 4 Compact Saved Demo cards directly below the centered composer */}
      <section aria-label={t("new.demos.label")} className="space-y-2.5">
        <p className="text-center text-[11px] font-bold uppercase tracking-widest text-ink-muted">
          {t("new.demos.label")}
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {DEMO_CARDS.map((card) => {
            const busy = launchingDemo === card.key;
            return (
              <button
                key={card.key}
                type="button"
                disabled={launchingDemo !== null || submitting}
                onClick={() => void launchDemo(card)}
                className="group flex flex-col justify-between gap-3 rounded-xl border-[1.5px] border-ink/20 bg-card p-3.5 text-left transition-transform duration-150 hover:-translate-y-0.5 hover:border-ink disabled:opacity-60"
              >
                <span className="font-hand text-lg font-bold leading-snug text-[#1E3A7A]">
                  {t(card.promptKey)}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full border border-ink/15 bg-paper px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                    {t(card.tagKey)}
                  </span>
                  {busy ? (
                    <Loader2 aria-hidden="true" className="size-3.5 animate-spin text-coral" />
                  ) : (
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
