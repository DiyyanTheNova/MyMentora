// ---- Path: apps/web/src/components/settings/ApiProvidersModal.tsx ----
"use client";

import {
  PROVIDER_CATALOG,
  type ByokProviderId,
  type ExternalByokProviderId,
  type ProviderTestStatus,
} from "@tutor/shared";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, X, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { testProviderConnection } from "@/lib/api-client";
import { applyByokState, getByokState, type ByokState } from "@/lib/byok-store";
import type { StringKey } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";

function cloneState(s: ByokState): ByokState {
  return {
    activeProvider: s.activeProvider,
    providers: {
      makron: { ...s.providers.makron },
      gemini: { ...s.providers.gemini },
      openai: { ...s.providers.openai },
      anthropic: { ...s.providers.anthropic },
      xai: { ...s.providers.xai },
      deepseek: { ...s.providers.deepseek },
    },
  };
}

function errorKeyForStatus(status: ProviderTestStatus): StringKey {
  switch (status) {
    case "invalid_key":
      return "api.err.invalid_key";
    case "quota_exceeded":
      return "api.err.quota_exceeded";
    case "network_error":
      return "api.err.network_error";
    default:
      return "api.err.error";
  }
}

export function ApiProvidersModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<ByokState>(() => cloneState(getByokState()));
  const [selectedTab, setSelectedTab] = useState<ByokProviderId>("default");
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testReason, setTestReason] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const current = cloneState(getByokState());
    setDraft(current);
    setSelectedTab(current.activeProvider);
    setShowKey(false);
    setTesting(false);
    setTestReason(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const catalogItem = PROVIDER_CATALOG.find((p) => p.id === selectedTab) ?? PROVIDER_CATALOG[0]!;
  const isExternal = selectedTab !== "default";
  const extId = isExternal ? (selectedTab as ExternalByokProviderId) : null;
  const entry = extId ? draft.providers[extId] : null;

  const updateExternal = (patch: Partial<{ apiKey: string; model: string; status: ProviderTestStatus | undefined }>) => {
    if (!extId) return;
    setTestReason(null);
    setDraft((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [extId]: {
          ...prev.providers[extId],
          ...patch,
        },
      },
    }));
  };

  const runTest = async () => {
    if (!extId || !entry || testing) return;
    const isZeroKey = Boolean(catalogItem.noKeyRequired);
    const trimmedKey = entry.apiKey.trim();
    if (!isZeroKey && !trimmedKey) {
      setTestReason(t("api.keyRequired"));
      updateExternal({ status: "error" });
      return;
    }
    setTesting(true);
    setTestReason(null);
    try {
      const res = await testProviderConnection({
        provider: extId,
        ...(isZeroKey ? {} : { api_key: trimmedKey }),
        model: entry.model,
      });
      if (res.ok && res.status === "ready") {
        updateExternal({ status: "ready" });
        setTestReason(null);
      } else {
        updateExternal({ status: res.status });
        setTestReason(t(errorKeyForStatus(res.status)));
      }
    } catch {
      updateExternal({ status: "network_error" });
      setTestReason(t("api.err.network_error"));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    const next = cloneState(draft);
    next.activeProvider = selectedTab;
    applyByokState(next);
    onClose();
  };

  const canSave =
    !isExternal ||
    (catalogItem.noKeyRequired
      ? Boolean(entry?.model.trim())
      : Boolean(entry?.apiKey.trim()) && Boolean(entry?.model.trim()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(20, 23, 34, 0.36)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-providers-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl shadow-xl"
        style={{
          background: "#FBF8F1",
          border: "1.5px solid #141722",
          color: "#141722",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Warm Editorial Paper Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ background: "#F6F0E4", borderBottom: "1.5px solid #141722" }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{ background: "#FBF8F1", border: "1.5px solid #141722" }}
            >
              <KeyRound className="size-4 text-[#141722]" aria-hidden />
            </span>
            <div>
              <h2 id="api-providers-title" className="font-display text-lg font-bold leading-tight text-[#141722]">
                {t("api.modalTitle")}
              </h2>
              <p className="text-xs text-[#5D616E]">{t("api.modalSubtitle")}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("api.close")}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#141722] transition hover:bg-[#EFE7D8]"
            style={{ border: "1px solid #DFD5C3" }}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Horizontal Provider Tabs */}
        <div
          role="tablist"
          aria-label={t("api.tabsLabel")}
          className="flex items-center gap-1.5 overflow-x-auto px-5 py-3"
          style={{ background: "#F6F0E4", borderBottom: "1px solid #DFD5C3" }}
        >
          {PROVIDER_CATALOG.map((item) => {
            const active = selectedTab === item.id;
            const extStatus = item.id !== "default" ? draft.providers[item.id].status : "ready";
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedTab(item.id);
                  setShowKey(false);
                  setTestReason(null);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition"
                style={{
                  background: active ? "#141722" : "#FBF8F1",
                  color: active ? "#F6F0E4" : "#141722",
                  border: active ? "1.5px solid #141722" : "1px solid #DFD5C3",
                }}
              >
                <span>{item.name}</span>
                {extStatus === "ready" && (
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: "#1E8E5A" }}
                    aria-hidden
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Tab Panel Body */}
        <div className="space-y-4 px-5 py-5" style={{ background: "#FBF8F1" }}>
          {selectedTab === "default" ? (
            <div
              className="rounded-xl p-4"
              style={{ background: "#F6F0E4", border: "1.5px solid #141722" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 text-[#1E8E5A]" aria-hidden />
                  <h3 className="text-sm font-bold text-[#141722]">{t("api.default.heading")}</h3>
                </div>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                  style={{ background: "#1E8E5A" }}
                >
                  <CheckCircle2 className="size-3" aria-hidden />
                  <span>{t("api.status.ready")}</span>
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#5D616E]">{t("api.default.desc")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#141722]"
                  style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                >
                  {t("api.default.badge")}
                </span>
                <span className="text-[11px] text-[#5D616E]">
                  Gemini · Groq · Cloudflare · OpenAI-compatible
                </span>
              </div>
            </div>
          ) : (
            entry && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#141722]">{catalogItem.name}</h3>

                  {/* Live Status Pill */}
                  {testing ? (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-[#141722]"
                      style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                    >
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                      <span>{t("api.status.testing")}</span>
                    </span>
                  ) : entry.status === "ready" ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                      style={{ background: "#1E8E5A" }}
                    >
                      <CheckCircle2 className="size-3" aria-hidden />
                      <span>{t("api.status.ready")}</span>
                    </span>
                  ) : entry.status ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                      style={{ background: "#D9534F" }}
                    >
                      <XCircle className="size-3" aria-hidden />
                      <span>{t("api.status.error")}</span>
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-[#5D616E]"
                      style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                    >
                      {t("api.status.untested")}
                    </span>
                  )}
                </div>

                {/* Masked API Key Input with Eye Toggle (hidden for zero-key Makron Core) */}
                {!catalogItem.noKeyRequired ? (
                  <div className="space-y-1.5">
                    <label htmlFor={`byok-key-${selectedTab}`} className="block text-xs font-bold text-[#141722]">
                      {t("api.keyLabel")}
                    </label>
                    <div
                      className="flex items-center gap-2 rounded-xl px-3 py-2"
                      style={{ background: "#EFE7D8", border: "1.5px solid #141722" }}
                    >
                      <input
                        id={`byok-key-${selectedTab}`}
                        type={showKey ? "text" : "password"}
                        value={entry.apiKey}
                        onChange={(e) => updateExternal({ apiKey: e.target.value, status: undefined })}
                        placeholder={catalogItem.keyPlaceholder ?? "API key"}
                        autoComplete="off"
                        spellCheck={false}
                        className="min-w-0 flex-1 bg-transparent font-mono text-sm text-[#141722] placeholder:text-[#5D616E]/65 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? t("api.hideKey") : t("api.showKey")}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#141722] hover:bg-[#FBF8F1]"
                      >
                        {showKey ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p
                    className="rounded-xl px-3 py-2.5 text-xs leading-relaxed text-[#5D616E]"
                    style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                  >
                    Zero API key required — routes directly through MyMenota&apos;s server-side Makron Core pool (`GET /api/health` + `/api/chat`).
                  </p>
                )}

                {/* Model Selector + Custom Model + Test Connection */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <label htmlFor={`byok-model-${selectedTab}`} className="block text-xs font-bold text-[#141722]">
                      {t("api.modelLabel")}
                    </label>
                    <select
                      id={`byok-model-${selectedTab}`}
                      value={
                        catalogItem.models.some((m) => m.id === entry.model) ? entry.model : "__custom__"
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "__custom__") {
                          if (catalogItem.models.some((m) => m.id === entry.model)) {
                            updateExternal({ model: "", status: undefined });
                          }
                        } else {
                          updateExternal({ model: val, status: undefined });
                        }
                      }}
                      className="w-full rounded-xl px-3 py-2.5 text-sm font-medium text-[#141722] focus:outline-none"
                      style={{ background: "#EFE7D8", border: "1.5px solid #141722" }}
                    >
                      {catalogItem.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id})
                        </option>
                      ))}
                      <option value="__custom__">{t("api.modelCustomOption")}</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => void runTest()}
                    disabled={testing}
                    className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold text-[#141722] transition hover:bg-[#EFE7D8] disabled:opacity-55"
                    style={{ background: "#FBF8F1", border: "1.5px solid #141722" }}
                  >
                    {testing && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                    <span>{t("api.testBtn")}</span>
                  </button>
                </div>

                {!catalogItem.models.some((m) => m.id === entry.model) && (
                  <input
                    type="text"
                    value={entry.model}
                    onChange={(e) => updateExternal({ model: e.target.value, status: undefined })}
                    placeholder={t("api.modelCustomPlaceholder")}
                    className="w-full rounded-xl px-3 py-2 font-mono text-sm text-[#141722] placeholder:text-[#5D616E]/65 focus:outline-none"
                    style={{ background: "#EFE7D8", border: "1.5px solid #141722" }}
                  />
                )}

                {testReason && (
                  <p
                    role="alert"
                    className="rounded-xl px-3 py-2 text-xs font-semibold"
                    style={{
                      background: "rgba(217, 83, 79, 0.08)",
                      border: "1px solid #D9534F",
                      color: "#D9534F",
                    }}
                  >
                    {testReason}
                  </p>
                )}
              </div>
            )
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-[#5D616E]">
            <ShieldCheck className="size-3.5 shrink-0 text-[#1E8E5A]" aria-hidden />
            <span>{t("api.securityNote")}</span>
          </p>
        </div>

        {/* Footer Actions */}
        <div
          className="flex items-center justify-end gap-2 px-5 py-3.5"
          style={{ background: "#F6F0E4", borderTop: "1px solid #DFD5C3" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-xs font-bold text-[#141722] transition hover:bg-[#EFE7D8]"
            style={{ background: "transparent", border: "1.5px solid #141722" }}
          >
            {t("api.cancel")}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            className="rounded-full px-5 py-2 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-45"
            style={{ background: "#D9534F", border: "1.5px solid #141722" }}
          >
            {t("api.saveApply")}
          </button>
        </div>
      </div>
    </div>
  );
}
