// ---- Path: /packages/shared/src/schemas/providers.ts ----
import { z } from "zod";

export const ByokProviderIdSchema = z.enum([
  "default",
  "makron",
  "gemini",
  "openai",
  "anthropic",
  "xai",
  "deepseek",
]);
export type ByokProviderId = z.infer<typeof ByokProviderIdSchema>;

export const ExternalByokProviderIdSchema = z.enum([
  "makron",
  "gemini",
  "openai",
  "anthropic",
  "xai",
  "deepseek",
]);
export type ExternalByokProviderId = z.infer<typeof ExternalByokProviderIdSchema>;

export const BYOK_HEADERS = {
  PROVIDER: "x-byok-provider",
  MODEL: "x-byok-model",
  KEY: "x-byok-key",
} as const;

export interface ProviderCatalogEntry {
  id: ByokProviderId;
  name: string;
  noKeyRequired?: boolean;
  keyPlaceholder?: string;
  defaultModel?: string;
  models: ReadonlyArray<{ id: string; label: string }>;
}

export const PROVIDER_CATALOG: ReadonlyArray<ProviderCatalogEntry> = [
  {
    id: "default",
    name: "Default (Free)",
    models: [],
  },
  {
    id: "makron",
    name: "Makron Core (Backup / Unlimited)",
    noKeyRequired: true,
    defaultModel: "default",
    models: [{ id: "default", label: "Makron Lite-Fast Core" }],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    keyPlaceholder: "AIza...",
    defaultModel: "gemini-3.5-flash-lite",
    models: [
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    keyPlaceholder: "sk-...",
    defaultModel: "gpt-4o-mini",
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o mini" },
      { id: "gpt-4o", label: "GPT-4o" },
      { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
    ],
  },
  {
    id: "anthropic",
    name: "Claude",
    keyPlaceholder: "sk-ant-...",
    defaultModel: "claude-sonnet-5-6",
    models: [
      { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
      { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4" },
    ],
  },
  {
    id: "xai",
    name: "xAI Grok",
    keyPlaceholder: "xai-...",
    defaultModel: "grok-4.7",
    models: [
      { id: "grok-4.7", label: "Grok 4.7" },
      { id: "grok-3-mini", label: "Grok 3 Mini" },
      { id: "grok-3", label: "Grok 3" },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    keyPlaceholder: "sk-...",
    defaultModel: "deepseek-flash",
    models: [
      { id: "deepseek-flash", label: "DeepSeek Flash" },
      { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
      { id: "deepseek-chat", label: "DeepSeek Chat" },
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner" },
    ],
  },
];

export const ProviderTestRequestSchema = z
  .object({
    provider: ExternalByokProviderIdSchema,
    api_key: z.string().trim().max(300).optional(),
    model: z.string().trim().min(1).max(120),
  })
  .superRefine((v, ctx) => {
    if (v.provider !== "makron" && (!v.api_key || v.api_key.length < 8)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "API key must be at least 8 characters",
        path: ["api_key"],
      });
    }
  });
export type ProviderTestRequest = z.infer<typeof ProviderTestRequestSchema>;

export const ProviderTestStatusSchema = z.enum([
  "ready",
  "invalid_key",
  "quota_exceeded",
  "network_error",
  "error",
]);
export type ProviderTestStatus = z.infer<typeof ProviderTestStatusSchema>;

export const ProviderTestResponseSchema = z.object({
  ok: z.boolean(),
  status: ProviderTestStatusSchema,
  message: z.string().max(300),
  messageKey: z.string().max(64),
});
export type ProviderTestResponse = z.infer<typeof ProviderTestResponseSchema>;

export const ByokOverrideBodySchema = z.object({
  byokProvider: ByokProviderIdSchema.optional(),
  byokModel: z.string().trim().min(1).max(120).optional(),
  byokApiKey: z.string().trim().min(8).max(300).optional(),
});
export type ByokOverrideBody = z.infer<typeof ByokOverrideBodySchema>;
