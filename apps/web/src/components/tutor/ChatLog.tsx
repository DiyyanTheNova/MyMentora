// ---- Path: apps/web/src/components/tutor/ChatLog.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { ExternalLink, RotateCcw } from "lucide-react";
import { useEffect, useRef } from "react";
import type { StringKey } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";

export function ChatLog({ compact = false }: { compact?: boolean }) {
  const { ctx, qa, actions, openPage, stream } = usePlayer();
  const { t, locale } = useLocale();
  const end = useRef<HTMLDivElement>(null);
  const waitingForAnswer =
    ctx.state === "ANSWERING_QA" &&
    ctx.qaRequestId !== null &&
    !qa.chat.some((m) => m.id === `${ctx.qaRequestId}:a` || m.id === `${ctx.qaRequestId}:err`);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [qa.chat, qa.queuedQuestion, waitingForAnswer]);

  if (
    qa.chat.length === 0 &&
    !qa.queuedQuestion &&
    !waitingForAnswer &&
    (compact || (stream.slides.length === 0 && !stream.meta?.title))
  ) {
    return compact ? null : <div className="min-h-0 flex-1" />;
  }
  const shown = compact ? qa.chat.slice(-2) : qa.chat;

  return (
    <ol
      className={`flex flex-col gap-3 overflow-y-auto px-4 py-3 ${compact ? "max-h-32" : "min-h-0 flex-1"}`}
      aria-label="Conversation"
    >
      {!compact && stream.meta?.title && (
        <li className="self-stretch">
          <div
            className="rounded-xl px-3 py-2 text-xs"
            style={{ background: TOKENS.paper, border: `1px solid ${TOKENS.border}`, color: TOKENS.inkMuted }}
          >
            <span className="font-semibold uppercase tracking-wide">{t("qa.sessionPrompt")}: </span>
            <span className="font-semibold" style={{ color: TOKENS.ink }}>
              {stream.meta.title}
            </span>
          </div>
        </li>
      )}

      {!compact && stream.slides.length > 0 && (
        <li className="self-stretch">
          <div className="flex flex-col gap-1.5">
            {stream.slides.map((slide, idx) => {
              const active = ctx.pointer.slide_index === idx;
              return (
                <button
                  key={`${slide.title}-${idx}`}
                  type="button"
                  onClick={() => actions.seek(idx)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition hover:bg-paper"
                  style={{
                    background: active ? TOKENS.card : TOKENS.paper,
                    border: `1.5px solid ${active ? TOKENS.ink : TOKENS.border}`,
                    color: TOKENS.ink,
                  }}
                >
                  <span className="min-w-0 truncate font-semibold">
                    <span className="mr-1.5 text-[11px]" style={{ color: active ? TOKENS.emerald : TOKENS.inkMuted }}>
                      {t("qa.sectionLabel").replace("{n}", String(idx + 1))}
                    </span>
                    {slide.title}
                  </span>
                  <span className="shrink-0 text-[10px] font-medium" style={{ color: TOKENS.inkMuted }}>
                    {slide.steps.length}
                  </span>
                </button>
              );
            })}
          </div>
        </li>
      )}
      {shown.map((m) => {
        const translated = m.isError && m.errorKey ? t(m.errorKey as StringKey) : "";
        const body = m.confirmKey
          ? t(m.confirmKey)
          : m.isError
            ? (translated && translated !== m.errorKey ? translated : m.text || t("error.generic"))
            : m.text;
        return (
          <li key={m.id} className={m.role === "student" ? "self-end" : "self-start"} style={{ maxWidth: "88%" }}>
            <div
              className="rounded-2xl px-3.5 py-2 text-sm leading-snug break-words"
              style={{
                background: m.role === "student" ? TOKENS.ink : m.isError ? "#FEF2F2" : TOKENS.paper,
                color: m.role === "student" ? TOKENS.paper : m.isError ? TOKENS.coral : TOKENS.ink,
                border:
                  m.role === "student"
                    ? "none"
                    : `1px solid ${m.isError ? TOKENS.coral : TOKENS.border}`,
              }}
            >
              {body}
              {m.isError && m.retryQuestion && (
                <button
                  type="button"
                  onClick={() => actions.askOrCommand(m.retryQuestion)}
                  className="mt-2 flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-semibold text-ink shadow-xs hover:bg-paper"
                  style={{ border: `1px solid ${TOKENS.border}` }}
                >
                  <RotateCcw aria-hidden="true" className="size-3" />
                  <span>{t("qa.retryAsk")}</span>
                </button>
              )}
            </div>
            {m.role === "tutor" && m.illustrationUrl && (
              <figure className="mt-2 overflow-hidden rounded-xl border border-ink/20 bg-card p-1.5 shadow-xs">
                <img
                  src={m.illustrationUrl}
                  alt="AI generated study sketch"
                  className="max-h-48 w-full rounded-lg object-contain"
                />
              </figure>
            )}
            {m.role === "tutor" &&
              (m.pages.length > 0 || (m.groundingLinks && m.groundingLinks.length > 0) || (m.ungrounded && stream.hasPdf)) && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {m.pages.map((pg) => (
                    <button
                      key={pg}
                      type="button"
                      onClick={() => openPage(pg)}
                      className="text-xs font-semibold underline-offset-2 hover:underline"
                      style={{ color: TOKENS.coral }}
                    >
                      [PDF p. {pg}]
                    </button>
                  ))}
                  {m.groundingLinks?.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-card px-2 py-0.5 text-[11px] font-semibold text-[#1E3A7A] hover:underline"
                    >
                      <span>{link.title}</span>
                      <ExternalLink aria-hidden="true" className="size-2.5" />
                    </a>
                  ))}
                  {m.ungrounded && stream.hasPdf && (
                    <span className="rounded px-1.5 py-0.5 text-[11px]" style={{ background: TOKENS.marker, color: TOKENS.ink }}>
                      {t("qa.not_in_pdf")}
                    </span>
                  )}
                </div>
              )}
          </li>
        );
      })}

      {qa.queuedQuestion && (
        <li className="self-end opacity-75" style={{ maxWidth: "88%" }}>
          <div
            className="rounded-2xl px-3.5 py-2 text-sm leading-snug break-words"
            style={{ background: TOKENS.ink, color: TOKENS.paper }}
          >
            {qa.queuedQuestion}
          </div>
          <p className="mt-1 text-right text-[11px]" style={{ color: TOKENS.inkMuted }}>
            {t("hand.raised")}
          </p>
        </li>
      )}

      {waitingForAnswer && (
        <li className="self-start" style={{ maxWidth: "88%" }}>
          <div
            className="inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-sm"
            style={{ background: TOKENS.paper, color: TOKENS.inkMuted, border: `1px solid ${TOKENS.border}` }}
          >
            <span className="inline-flex gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink/40" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink/40" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink/40" />
            </span>
            <span>{locale === "bn" ? t("qa.thinking") : t("qa.thinking")}</span>
          </div>
        </li>
      )}

      <div ref={end} />
    </ol>
  );
}
