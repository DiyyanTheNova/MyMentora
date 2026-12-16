// ---- Path: apps/web/src/hooks/useAudioPlayer.ts ----
"use client";
import { useCallback, useEffect, useState } from "react";
import { SharedAudioPlayer } from "../lib/tts/shared-audio";

/** Owns the single <audio> singleton (I-1) shared by the Kokoro and Server tiers. */
export function useAudioPlayer(): {
  player: SharedAudioPlayer;
  unlock: () => void;
  autoplayBlocked: boolean;
} {
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [player] = useState(() => new SharedAudioPlayer());

  useEffect(() => {
    player.setAutoplayListener(setAutoplayBlocked);
    return () => {
      player.setAutoplayListener(undefined);
      player.stop();
    };
  }, [player]);

  const unlock = useCallback(() => {
    setAutoplayBlocked(false);
    player.unlock();
  }, [player]);

  return { player, unlock, autoplayBlocked };
}
