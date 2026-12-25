// ---- Path: /apps/api/src/services/ai/chain.ts ----
import type { ChainEntry, ProviderName } from "./provider";

export type { ChainEntry, ProviderName };

const VALID_PROVIDERS = new Set<ProviderName>(["gemini", "groq", "openai", "cloudflare", "muxai", "makron"]);

/**
 * Parses `"provider:model,provider:model,..."` (D17).
 * Splits on the FIRST `:` only so model IDs containing `/` or `:` stay intact.
 */
export function parseChain(raw: string): ChainEntry[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const entries: ChainEntry[] = [];
  for (const segment of trimmed.split(",")) {
    const item = segment.trim();
    if (!item) continue;
    const colonIdx = item.indexOf(":");
    if (colonIdx <= 0 || colonIdx === item.length - 1) {
      throw new Error(`Invalid chain entry: ${item}`);
    }
    const providerRaw = item.slice(0, colonIdx).trim();
    const model = item.slice(colonIdx + 1).trim();
    if (!VALID_PROVIDERS.has(providerRaw as ProviderName) || !model) {
      throw new Error(`Unsupported provider in chain entry: ${item}`);
    }
    entries.push({ provider: providerRaw as ProviderName, model });
  }
  return entries;
}

export function chainKey(entry: ChainEntry): string {
  return `${entry.provider}:${entry.model}`;
}
