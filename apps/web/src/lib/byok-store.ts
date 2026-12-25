// ---- Path: apps/web/src/lib/byok-store.ts ----
"use client";

import {
  BYOK_HEADERS,
  PROVIDER_CATALOG,
  type ByokProviderId,
  type ExternalByokProviderId,
  type ProviderTestStatus,
} from "@tutor/shared";
import { useSyncExternalStore } from "react";

export interface ProviderConfigEntry {
  apiKey: string;
  model: string;
  status?: ProviderTestStatus | undefined;
}

export interface ByokState {
  activeProvider: ByokProviderId;
  providers: Record<ExternalByokProviderId, ProviderConfigEntry>;
}

function makeDefaultProviders(): Record<ExternalByokProviderId, ProviderConfigEntry> {
  const out = {} as Record<ExternalByokProviderId, ProviderConfigEntry>;
  for (const item of PROVIDER_CATALOG) {
    if (item.id === "default") continue;
    out[item.id] = {
      apiKey: "",
      model: item.defaultModel ?? item.models[0]?.id ?? "",
      status: undefined,
    };
  }
  return out;
}

/**
 * Security rule: API keys live strictly in JS memory for the current session.
 * Never written to localStorage, sessionStorage, cookies, or Postgres.
 */
let state: ByokState = {
  activeProvider: "default",
  providers: makeDefaultProviders(),
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function getByokState(): ByokState {
  return state;
}

export function subscribeByok(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useByokState(): ByokState {
  return useSyncExternalStore(subscribeByok, getByokState, getByokState);
}

export function applyByokState(next: ByokState): void {
  state = {
    activeProvider: next.activeProvider,
    providers: {
      makron: { ...next.providers.makron },
      gemini: { ...next.providers.gemini },
      openai: { ...next.providers.openai },
      anthropic: { ...next.providers.anthropic },
      xai: { ...next.providers.xai },
      deepseek: { ...next.providers.deepseek },
    },
  };
  emit();
}

/** Returns optional BYOK override fields for JSON / multipart request bodies (avoids CORS custom header preflights). */
export function getActiveByokBodyFields(): {
  byokProvider?: ExternalByokProviderId;
  byokModel?: string;
  byokApiKey?: string;
} {
  if (state.activeProvider === "default") return {};
  const entry = state.providers[state.activeProvider];
  const model = entry?.model.trim() ?? "default";
  if (state.activeProvider === "makron") {
    return {
      byokProvider: "makron",
      byokModel: model || "default",
    };
  }
  const key = entry?.apiKey.trim() ?? "";
  if (!key || !model) return {};
  return {
    byokProvider: state.activeProvider,
    byokModel: model,
    byokApiKey: key,
  };
}

/** Returns optional BYOK headers ONLY when an external provider is active with a key in memory. */
export function getActiveByokHeaders(): Record<string, string> {
  if (state.activeProvider === "default") return {};
  const entry = state.providers[state.activeProvider];
  const model = entry?.model.trim() ?? "default";
  if (state.activeProvider === "makron") {
    return {
      [BYOK_HEADERS.PROVIDER]: "makron",
      [BYOK_HEADERS.MODEL]: model || "default",
    };
  }
  const key = entry?.apiKey.trim() ?? "";
  if (!key || !model) return {};
  return {
    [BYOK_HEADERS.PROVIDER]: state.activeProvider,
    [BYOK_HEADERS.MODEL]: model,
    [BYOK_HEADERS.KEY]: key,
  };
}
