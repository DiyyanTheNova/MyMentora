// ---- Path: apps/web/src/hooks/useVoiceEngine.ts ----
"use client";
import { LIMITS } from "@tutor/shared";
import type { Language, VoicePresetId } from "@tutor/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PREFS, loadPrefs, savePrefs, type Prefs } from "../lib/prefs";
import { getCapabilities } from "../lib/api-client";
import { setUiSoundsVoiceActive } from "../lib/audio/ui-sounds";
import { useAuthSession } from "./useAuthSession";
import { bridgeText } from "../lib/tts/bridge";
import {
  BrowserDriver,
  browserSpeechSupported,
  hasNaturalBrowserVoice,
  listVoices,
  unlockBrowserSpeech,
} from "../lib/tts/browser-driver";
import { CaptionDriver } from "../lib/tts/caption-driver";
import { SpeechController } from "../lib/tts/controller";
import { KokoroDriver, type KokoroStatus } from "../lib/tts/kokoro-driver";
import { clamp } from "../lib/tts/plan";
import { ServerDriver } from "../lib/tts/server-driver";
import type { SpeechItem, TierPref } from "../lib/tts/types";
import { useAudioPlayer } from "./useAudioPlayer";

export type VoiceOption = { uri: string; label: string };

export function useVoiceEngine(lessonId: string, language: Language) {
  const { sessionReady } = useAuthSession({ autoGuest: true });
  const { player, unlock: unlockAudio, autoplayBlocked } = useAudioPlayer();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const prefsRef = useRef<Prefs>(DEFAULT_PREFS);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMutedState] = useState(false);
  const [kokoroStatus, setKokoroStatus] = useState<KokoroStatus>("idle");
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [hasNaturalVoice, setHasNaturalVoice] = useState(true);
  const [serverTtsEnabled, setServerTtsEnabled] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const serverTtsRef = useRef(true);

  const engine = useMemo(() => {
    const browser = new BrowserDriver(() => prefsRef.current.voice);
    const kokoro = new KokoroDriver(player, setKokoroStatus, () => prefsRef.current.voicePreset);
    const server = new ServerDriver(
      player,
      () => prefsRef.current.voicePreset,
      (err) => setStudioError(err),
    );
    const controller = new SpeechController({
      drivers: { browser, kokoro, server, caption: new CaptionDriver() },
      caps: (lang) => ({ browser: browser.canSpeak(lang), kokoro: kokoro.canSpeak(lang), server: serverTtsRef.current }),
      pref: () => prefsRef.current.ttsTier,
    });
    return { controller, kokoro, server };
  }, [player]);

  // Load prefs after mount (SSR-safe) and check server TTS capability only after auth session is ready.
  useEffect(() => {
    const p = loadPrefs();
    prefsRef.current = p;
    setPrefs(p);
    if (p.kokoroOptIn && p.ttsTier === "kokoro") engine.kokoro.warmup();
  }, [engine]);

  useEffect(() => {
    if (!sessionReady) return;
    let active = true;
    void getCapabilities()
      .then((cap) => {
        if (!active) return;
        const studioLive = cap.studioAvailable ?? cap.ttsEnabled;
        serverTtsRef.current = studioLive;
        setServerTtsEnabled(studioLive);
        // Default to human-like Studio Voice (Tier 3) when configured unless the student manually picked another tier.
        if (studioLive && (!prefsRef.current.ttsTierSetByUser || prefsRef.current.ttsTier === "server")) {
          const defaultStudio: VoicePresetId = language === "bn" ? "Aoede" : "Kore";
          const curPreset = prefsRef.current.voicePreset;
          const keepStudioChoice =
            prefsRef.current.ttsTierSetByUser &&
            ["Kore", "Aoede", "Puck", "Charon", "Fenrir", "Leda"].includes(curPreset);
          const next: Prefs = {
            ...prefsRef.current,
            ttsTier: "server",
            voicePreset: keepStudioChoice ? curPreset : defaultStudio,
          };
          prefsRef.current = next;
          setPrefs(next);
        } else if (!studioLive && !prefsRef.current.ttsTierSetByUser && prefsRef.current.ttsTier === "server") {
          const next: Prefs = {
            ...prefsRef.current,
            ttsTier: "browser",
            voicePreset: "browser_auto",
          };
          prefsRef.current = next;
          setPrefs(next);
        }
      })
      .catch(() => {
        if (active) {
          serverTtsRef.current = false;
          setServerTtsEnabled(false);
        }
      });
    return () => {
      active = false;
    };
  }, [sessionReady, language]);

  // Auto-mute procedural UI sounds while tutor TTS voice is actively speaking.
  useEffect(() => {
    setUiSoundsVoiceActive(speaking);
    return () => setUiSoundsVoiceActive(false);
  }, [speaking]);

  // Browser voices load asynchronously.
  useEffect(() => {
    if (!browserSpeechSupported()) return;
    const refresh = () => {
      const unique = Array.from(
        new Map(
          listVoices(language).map((v) => [v.voiceURI, { uri: v.voiceURI, label: `${v.name} (${v.lang})` }]),
        ).values(),
      );
      setVoices(unique);
      setHasNaturalVoice(unique.length === 0 ? false : hasNaturalBrowserVoice(language));
    };
    refresh();
    window.speechSynthesis.addEventListener("voiceschanged", refresh);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", refresh);
  }, [language]);

  useEffect(
    () => () => {
      engine.controller.cancel();
      engine.kokoro.dispose();
    },
    [engine],
  );

  const speak = useCallback(
    (item: SpeechItem, cb: { onProgress(p: number): void; onEnded(): void }) => {
      setSpeaking(true);
      engine.controller.speak(item, prefsRef.current.rate, {
        onProgress: cb.onProgress,
        onEnded: () => {
          setSpeaking(false);
          cb.onEnded();
        },
      });
    },
    [engine],
  );

  const cancel = useCallback(() => {
    engine.controller.cancel();
    setSpeaking(false);
  }, [engine]);

  const pauseSpeech = useCallback(() => {
    engine.controller.pause();
    setSpeaking(false);
  }, [engine]);

  const resumeSpeech = useCallback(() => {
    engine.controller.resume();
    setSpeaking(true);
  }, [engine]);

  const setMuted = useCallback(
    (next: boolean) => {
      setMutedState(next);
      engine.controller.setMuted(next);
    },
    [engine],
  );

  const toggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      engine.controller.setMuted(next);
      return next;
    });
  }, [engine]);

  const unlock = useCallback(() => {
    unlockAudio();
    unlockBrowserSpeech();
  }, [unlockAudio]);

  const prefetch = useCallback(
    (item: SpeechItem) => {
      if (prefsRef.current.ttsTier === "server") engine.server.prefetch(item);
    },
    [engine],
  );

  const update = useCallback((patch: Partial<Prefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    savePrefs(next);
    setPrefs(next);
  }, []);

  /** R-23/R-24: rate and tier changes apply from the NEXT step (speak() reads prefsRef at start). */
  const setRate = useCallback(
    (r: number) => update({ rate: Math.round(clamp(r, LIMITS.TTS_RATE_MIN, LIMITS.TTS_RATE_MAX) * 10) / 10 }),
    [update],
  );
  const setVoice = useCallback((uri: string) => update({ voice: uri }), [update]);
  const setVoicePreset = useCallback((voicePreset: VoicePresetId) => update({ voicePreset }), [update]);
  const setVoiceCommandsEnabled = useCallback(
    (voiceCommandsEnabled: boolean) => update({ voiceCommandsEnabled }),
    [update],
  );

  /** Returns false when the tier needs an opt-in first (Kokoro) — the UI then shows KokoroOptInDialog. */
  const chooseTier = useCallback(
    (t: TierPref): boolean => {
      if (t === "kokoro" && !prefsRef.current.kokoroOptIn) return false;
      const defaultPreset: VoicePresetId =
        t === "browser" ? "browser_auto"
        : t === "kokoro" ? (prefsRef.current.voicePreset.startsWith("kokoro_") ? prefsRef.current.voicePreset : "kokoro_heart")
        : ["Kore", "Aoede", "Puck", "Charon", "Fenrir", "Leda"].includes(prefsRef.current.voicePreset)
          ? prefsRef.current.voicePreset
          : "Kore";
      update({ ttsTier: t, ttsTierSetByUser: true, voicePreset: defaultPreset });
      if (t === "kokoro") engine.kokoro.warmup();
      return true;
    },
    [engine, update],
  );
  const acceptKokoro = useCallback(() => {
    const preset: VoicePresetId = prefsRef.current.voicePreset.startsWith("kokoro_")
      ? prefsRef.current.voicePreset
      : "kokoro_heart";
    update({ kokoroOptIn: true, ttsTier: "kokoro", ttsTierSetByUser: true, voicePreset: preset });
    engine.kokoro.warmup();
  }, [engine, update]);

  /** 1-tap preview using a server-resolvable bridge phrase ("hand_ack"). Never interrupts active speech. */
  const previewVoice = useCallback(() => {
    if (speaking) return;
    unlock();
    speak(
      {
        lessonId,
        lang: language,
        text: bridgeText(language, "hand_ack"),
        ref: { kind: "bridge", key: "hand_ack" },
      },
      { onProgress: () => undefined, onEnded: () => undefined },
    );
  }, [lessonId, language, speaking, speak, unlock]);

  return {
    lessonId,
    prefs,
    speaking,
    muted,
    autoplayBlocked,
    setMuted,
    toggleMute,
    pauseSpeech,
    resumeSpeech,
    kokoroStatus,
    kokoroSupported: KokoroDriver.supported(),
    hasNaturalVoice,
    serverTtsEnabled,
    studioError,
    voices,
    speak,
    cancel,
    unlock,
    prefetch,
    previewVoice,
    setRate,
    setVoice,
    setVoicePreset,
    setVoiceCommandsEnabled,
    chooseTier,
    acceptKokoro,
  };
}
export type VoiceEngine = ReturnType<typeof useVoiceEngine>;
