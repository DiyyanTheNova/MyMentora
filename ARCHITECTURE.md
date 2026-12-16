# MyMenota — ARCHITECTURE.md

**Status:** LOCKED v1.0.1 · **Launch:** 2026-12-26 · **Build window:** 2026-12-06 → 2026-12-25 (20 days) · **Team:** solo · **Run cost:** $0/month

**Authority:** Project Instructions win on conflict. This file is the single source of truth for Modules 1–7. To deviate: edit this file first, then code.

**Tags:** `D#` decision · `T#` transition · `I-#` invariant · `R-##` race rule · `S-##` security control. Put the tag in a code comment where you obey the rule.

> [!IMPORTANT]
> **v1.0.1 Audit Fixes & Workspace M1–M2 Reconciliation Notes (applied 2026-12-07):**
> 1. **DB constraint vs. async ingest (`0002_tables.sql` ↔ §4.3):** Relax `lessons_pdf_requires_path` to `check (source_kind <> 'pdf' or pdf_storage_path is not null)` so `POST /v1/lessons` can insert `status = 'queued'` before worker-thread `pdfjs` sets `pdf_page_count` in ingest step 1. *(Note: current `0002_tables.sql` still checks `pdf_page_count is not null` and will be updated in a migration alongside Module 3's `POST /v1/lessons`.)*
> 2. **State machine null resume (`T4 → T20 → T26 → T32`):** `T4` sets `resumeAfter ??= pointer`, and `T32`–`T34` evaluate `nextOf(awaitedAfter(ctx))` so returning from `WAITING_SOCRATIC_INPUT` after a Socratic Q&A cycle never reads a null anchor.
> 3. **CI amber grep gate vs. Tailwind `@theme` (D28 ↔ §6.7):** Gate #5 excludes both `RaiseHandButton` and `globals.css` (`grep -Ev "RaiseHandButton|globals\.css"`).
> 4. **Spec cleanups:** Restored full S-43 Pino redaction paths in §6.7, clarified §5.3 transition count (`44 transitions: T1–T42 + T8b, T27b`), and documented dynamic rendering (`headers()` / `connection()`) in §6.2 for Next.js 15 per-request CSP nonces.
> 5. **Existing Modules 1–2 alignment:** Current code on disk (`@tutor/shared`, `@tutor/api` M2 skeleton/ingest/RAG, `supabase/migrations/0001`–`0006`) already includes verified M1–M2 adaptations (`PDF_MAX_BYTES = 20 MB`, `BOARD_SUMMARY_MAX_CHARS = 1500`, `pdf-worker.ts` → `dist/pdf-worker.js`, `0006_chunks_nullable_embedding.sql`, `TRUST_PROXY` 1-hop `TrustProxyFunction`, 9-state playback reducer using `resumePointer`/`resumeEnd`, `draw_fraction_model` without `between`, `draw_geometry` with `right_angles`, `LLM_*_PROVIDER` alongside `LLM_*_CHAIN`, and `apps/api/src/config/env.ts`). Remaining gaps (`@tutor/shared/fixtures`, `PAUSED`/`PAUSE`/`UNPAUSE`/`snapshotSeq`, `embed_model` + `illustrations` schema/columns, `0002` CHECK constraint relaxation, and Modules 3–7) will be reconciled when implementing Modules 3–7.

---

## 0. Locked Decisions & Conventions

| # | Decision | Rule |
|---|---|---|
| D1 | Package names | `@tutor/web`, `@tutor/api`, `@tutor/shared`. Import shared only as `@tutor/shared`. `web` and `api` never import each other. |
| D2 | Runtime | Node 22 LTS, TypeScript 5.x `strict` + `noUncheckedIndexedAccess`, ESM everywhere, Zod v3 (`zod@^3.25`, `import { z } from "zod"`). |
| D3 | Shared build | `@tutor/shared` exports TS source (`"exports": {".": "./src/index.ts"}`). Web: `transpilePackages: ["@tutor/shared"]`. API: `tsx` in dev, `tsup` (with `noExternal: ["@tutor/shared"]`) in prod. Shared depends on `zod` only — no Node, DOM, `fetch`, or timers (the reducer is pure). |
| D4 | Ports & hosts | Web `3000`, API `4000`, API binds `HOST=0.0.0.0`. Web reaches the API via `NEXT_PUBLIC_API_URL`. |
| D5 | Guest identity | Supabase Anonymous Sign-Ins. A guest is a real `auth.users` row (`is_anonymous=true`, role `authenticated`). No custom guest cookie/table. |
| D6 | Guest → user | In-place upgrade only (`updateUser({email})` / `linkIdentity`): same `uid`, nothing to migrate. No claim tickets, no `migrate_guest_data`, no `guest_migrations` in v1. Signing in to an existing account abandons the guest's lessons (UI must say so and require a confirm). |
| D7 | Teacher notes | `teacher_notes` (incl. `board_summary`) never leaves the server. Stored only in `lesson_private` (RLS on, zero policies, zero grants). Client sees only `PublicLessonProtocol`. |
| D8 | LLM never emits geometry | Actions carry logical data (math coords, node/edge lists, fractions). Client layout engines compute all pixels. Rough.js seeds derive from the action id; layout code never calls `Math.random()`. |
| D9 | Ink is derived | `write_text`/`render_latex` use a `style` enum; colour comes from `STYLE_INK` in shared. The model cannot pick colours. |
| D10 | Languages | Contracts support `en \| bn \| banglish` (the DB enum is expensive to change later). v1 UI ships English only (`i18n/en.ts`; `bn.ts` is post-launch). `"Banglish"` = Bangla-script prose + English STEM terms — never romanised Bangla. |
| D11 | Fonts | Self-hosted `@fontsource/*` only (`Playfair Display`, `Kalam`, `Figtree`; `Hind Siliguri` bengali subset as the Bangla fallback). Zero external font/script CDNs. |
| D12 | Server-authoritative | Client sends pointers (`slide_index`, `step_index`), never slide JSON, notes, or text-to-speak. |
| D13 | Streaming transport | SSE over `fetch` + `ReadableStream` (not `EventSource`) so `Authorization` headers and `POST` bodies work. Browser → API directly (never proxied through Vercel/Netlify functions). |
| D14 | Single instance | In-memory `LessonStreamHub` assumes one API instance (Render Free). Instance sleep/restart loses in-flight generations; ready lessons always replay from the DB with zero model calls. |
| D15 | Embeddings | Fixed 768 dimensions, cosine distance. Every chunk records `embed_model`; a query only matches chunks of the same model (vector spaces are not interchangeable → no embedding failover; failure → keyword/page-order RAG). |
| D16 | Web state | React Context + `useReducer` only. No Redux/Zustand/Jotai/Recoil. |
| D17 | Model IDs | Never hardcoded. Tiers resolve from `.env` chains (`provider:model,provider:model,…`). IDs listed in this file are candidates, pinned by `pnpm --filter @tutor/api verify:models`. |
| D18 | PDF viewing | Citations open a server-rendered page PNG in a drawer. The raw PDF is never sent to or rendered in the browser. Authenticated images are fetched with `fetch` → `blob:` URL. |
| D19 | TTS text is server-resolved | `/v1/tts` accepts a reference (`step` / `qa` / `bridge` key), never arbitrary text → no free-TTS proxy. |
| D20 | Demo insurance | Three golden lessons (one per mode) live in `@tutor/shared/fixtures`; teacher notes for them in `apps/api/src/fixtures/notes/`. Used by `POST /v1/demo/:slug` and automatically when every provider is down (`DEMO_FIXTURE_FALLBACK=true`). Zero AI cost. |
| D21 | Degrade, never die | Every external dependency has a lower tier (see §4.8). Playback must never deadlock on audio failure. |
| D22 | No snapshot storage | Circle & Ask PNGs are validated, re-encoded and sent to the vision model in memory only. Never written to disk/Storage; only `snapshot_meta` is logged. |
| D23 | Deletes go through the API | Clients have no `DELETE` on `lessons` (or API-mediated delete only). `DELETE /v1/lessons/:id` removes DB rows and the storage prefix. |
| D24 | Captcha | Turnstile is wired but bypassed when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is blank (v1 default). |
| D25 | Deferred past 2026-12-26 | Claim tickets / guest migration, Turnstile enforcement, hourly purge cron, Bangla UI strings, multi-instance hub. |
| D26 | `at` timing | `at` is optional on the model wire format; `step-guard` fills it. Everything stored or emitted has it (`checkProtocol` enforces). |
| D27 | Env loading | One root `.env`. API: `tsx`/`node --env-file=../../.env`. Web: `next.config.ts` calls `loadEnvConfig(root)` from `@next/env`. Web code reads env only via `src/lib/env.ts` (Zod-parsed `NEXT_PUBLIC_*`). |
| D28 | Tailwind v4 | No `tailwind.config.ts`. Tokens live in `globals.css` under `@theme`; `tokens-sync.test.ts` asserts they equal `TOKENS` in shared. |
| D29 | Sized for Render Free (512 MB) | Target worker limits: PDF ≤ 10 MB (note: M1/M2 workspace currently uses 20 MB), PDF worker heap 192 MB, `INGEST_CONCURRENCY=1`, `STRONG_MODEL_CONCURRENCY=2`, per-page raster ≤ 4 MP. |
| D30 | Banned tech | Vue, Astro, Three.js/WebGL, Redux-family — enforced by ESLint `no-restricted-imports` (§6.1). |

---

## 1. Monorepo Tree & Root Env

```text
mymenota/
├─ package.json                     # private; scripts: dev (pnpm -r --parallel dev), build, typecheck, lint (eslint .), test (pnpm -r test)
├─ pnpm-workspace.yaml              # packages: ["apps/*", "packages/*"]; pnpm v12 allowBuilds: esbuild, sharp, @napi-rs/canvas
├─ tsconfig.base.json               # strict, noUncheckedIndexedAccess, ES2022, moduleResolution Bundler
├─ .nvmrc                           # 22
├─ .env.example                     # see below
├─ .gitignore
├─ .gitleaks.toml
├─ .prettierrc.json
├─ eslint.config.mjs                # single flat config (rules in §6.1)
├─ render.yaml                      # Render Blueprint: web service (api), plan free, healthCheckPath /health, TRUST_PROXY=true
├─ README.md
├─ ARCHITECTURE.md
├─ .github/workflows/
│  ├─ ci.yml                        # install → typecheck → lint → test → audit → secret/grep gates (§6.7)
│  └─ keepalive.yml                 # cron every 5 days: GET {API}/health?deep=1 (wakes Render, touches Supabase)
│
├─ supabase/
│  ├─ config.toml                   # anonymous sign-ins ON, manual linking ON, captcha OFF (v1), jwt_expiry 3600
│  └─ migrations/
│     ├─ 0001_extensions_enums.sql
│     ├─ 0002_tables.sql
│     ├─ 0003_functions_triggers.sql
│     ├─ 0004_rls_grants.sql
│     ├─ 0005_storage.sql
│     └─ 0006_chunks_nullable_embedding.sql  # (already in workspace; idempotent drop not null on embedding)
│
├─ packages/
│  └─ shared/
│     ├─ package.json               # name @tutor/shared; deps: zod only
│     ├─ tsconfig.json
│     ├─ vitest.config.ts
│     ├─ src/
│     │  ├─ index.ts                # barrel
│     │  ├─ constants.ts            # LIMITS, DAILY_QUOTAS, SCHEMA_VERSION
│     │  ├─ bridge-phrases.ts       # fixed phrases per language: hand_ack, resume, still_there, reveal_confirm
│     │  ├─ design-tokens.ts        # TOKENS + STYLE_INK
│     │  ├─ citations.ts            # parseCitations(): /\[PDF p\. (\d{1,3})\]/
│     │  ├─ utils/tokens.ts         # estimateTokens() (pure, script-aware)
│     │  ├─ schemas/
│     │  │  ├─ common.ts            # Language, Mode, Ink, ids, safeText, PlaybackPointer
│     │  │  ├─ canvas-actions.ts    # 12 action schemas + CanvasActionSchema union
│     │  │  ├─ validators.ts        # isSafeExpr, LATEX_DENY, checkActionSemantics, checkStep
│     │  │  ├─ lesson-protocol.ts   # Step/Slide/TeacherNotes/LessonProtocol/PublicLessonProtocol/Pass2 + QA wire lines
│     │  │  ├─ api.ts               # request/response contracts + errors
│     │  │  └─ sse.ts               # SseEventSchema (lesson stream + QA stream)
│     │  ├─ playback/
│     │  │  ├─ types.ts             # states, context, events, effects (§5.1)
│     │  │  └─ machine.ts           # PURE reducer: (ctx, event) => { ctx, effects[] }
│     │  └─ fixtures/
│     │     ├─ index.ts             # GOLDEN_LESSONS, SAMPLE_LESSONS, goldenFor(mode)
│     │     ├─ golden-topic-explainer.ts
│     │     ├─ golden-socratic-helper.ts
│     │     ├─ golden-exam-prep.ts    # together the 3 goldens use all 12 action types
│     │     └─ samples.ts           # 4 sample questions: fractions, x+5=12, sky, triangle
│     └─ test/
│        ├─ schemas.test.ts         # valid/invalid fixtures per action (all 12)
│        ├─ protocol-rules.test.ts  # mode rules, citation rules, annotate refs, teacher_notes omitted
│        ├─ fixtures.test.ts        # every fixture validates against PublicLessonProtocolSchema
│        ├─ tokens.test.ts
│        └─ machine.test.ts         # full T1–T44 table + property tests (§5.4)
│
└─ apps/
   ├─ api/
   │  ├─ package.json               # scripts: dev, build, start, typecheck, lint, test, try:ingest, smoke:lessons, verify:models
   │  │                             # deps: fastify, @fastify/{cors,helmet,rate-limit,multipart}, fastify-plugin, fastify-type-provider-zod,
   │  │                             # @supabase/supabase-js, jose, pdfjs-dist, @napi-rs/canvas, sharp, pino, zod. NO AI SDKs (plain fetch).
   │  ├─ tsconfig.json
   │  ├─ tsup.config.ts             # entries: server.ts + pdf-worker (dist/server.js + dist/pdf-worker.js); noExternal @tutor/shared
   │  ├─ vitest.config.ts
   │  ├─ scripts/
   │  │  ├─ smoke-lessons.ts        # all 3 modes, fake AI offline; `-- --live` uses real keys
   │  │  ├─ try-ingest.ts
   │  │  └─ verify-models.ts        # pings every chain entry with a tiny request; prints pass/fail table
   │  ├─ src/
   │  │  ├─ server.ts               # boot: env → listen(HOST,PORT) → graceful shutdown
   │  │  ├─ app.ts                  # buildApp(): errors → security → auth → rate-limit → supabase → quota → sse → routes
   │  │  ├─ config/env.ts           # Zod env; parses chains; exits on invalid (prints variable NAMES only)
   │  │  ├─ plugins/
   │  │  │  ├─ errors.ts            # all errors → ApiErrorSchema; never leaks stack/provider/SQL text
   │  │  │  ├─ security.ts          # helmet (default-src 'none'), CORS exact-origin, trustProxy 1-hop fn when TRUST_PROXY=true
   │  │  │  ├─ auth.ts              # jose + JWKS → request.owner {id,isAnonymous,jwt}; requireOwner on /v1
   │  │  │  ├─ rate-limit.ts        # per-IP + per-owner, route presets
   │  │  │  ├─ supabase.ts          # ONLY file (with env.ts) that touches SERVICE_ROLE_KEY; userClient(jwt) factory
   │  │  │  ├─ quota.ts             # bump_usage() RPC then compare to DAILY_QUOTAS; fails closed (503)
   │  │  │  └─ sse.ts               # reply.sse(): headers, 15 s heartbeat, Last-Event-ID, abort handling, SseEventSchema gate
   │  │  ├─ routes/
   │  │  │  ├─ health.ts            # GET /health[?deep=1]
   │  │  │  ├─ lessons.ts           # POST /v1/lessons · GET /v1/lessons/:id · DELETE /v1/lessons/:id · GET /v1/lessons/:id/stream
   │  │  │  ├─ lessons.pages.ts     # GET /v1/lessons/:lessonId/pages/:page (PNG)
   │  │  │  ├─ illustrations.ts     # GET /v1/lessons/:lessonId/illustrations/:slideIndex (WebP, optional)
   │  │  │  ├─ qa.ts                # POST /v1/qa (json | multipart) → SSE
   │  │  │  ├─ stt.ts               # POST /v1/stt
   │  │  │  ├─ tts.ts               # POST /v1/tts → audio/wav
   │  │  │  └─ demo.ts              # POST /v1/demo/:slug
   │  │  ├─ services/
   │  │  │  ├─ ingest/
   │  │  │  │  ├─ pdf-validate.ts   # magic bytes, size, %%EOF, /Encrypt, dangerous tokens (decodes #XX name escapes)
   │  │  │  │  ├─ pdf-worker.ts     # worker_threads entry (compiled to dist/pdf-worker.js): pdfjs parse + text + raster; empty env
   │  │  │  │  ├─ pdf-extract.ts    # runs worker (memory limits, 30 s, env:{}) → pages[{page,text,needsOcr}]
   │  │  │  │  ├─ ocr.ts            # scanned pages → vision chain, batches of 4
   │  │  │  │  ├─ sanitize.ts       # NFKC, strip control/bidi (keep Bangla ZWJ/ZWNJ), injection heuristics, spotlight wrapper
   │  │  │  │  ├─ chunker.ts        # ~400 tok / 50 overlap, never crosses a page
   │  │  │  │  ├─ embed.ts          # batches of 64 → 768-d → lesson_chunks (null embedding on failure)
   │  │  │  │  ├─ page-render.ts    # page → PNG, cached in Storage
   │  │  │  │  └─ ingest.ts         # orchestrates the above, reports phases
   │  │  │  ├─ ai/
   │  │  │  │  ├─ provider.ts       # ChatProvider interface, ProviderError, FAILOVER_KINDS
   │  │  │  │  ├─ chain.ts          # parseChain("provider:model,…"), capability filter
   │  │  │  │  ├─ circuit-breaker.ts# per (provider,model): 3 failures → open 60 s; 429 honours Retry-After (≤ 60 s)
   │  │  │  │  ├─ router.ts         # tier → chain; immediate failover; mid-stream continuation; escalation
   │  │  │  │  ├─ budget.ts         # per-role token caps; GLOBAL_DAILY_AI_CALL_CAP; illustration cap
   │  │  │  │  ├─ providers/{gemini.ts,groq.ts}
   │  │  │  │  ├─ prompts/{shared-rules.ts,planner.ts,stepper.ts,circle-inspect.ts,qa.ts,socratic.ts}
   │  │  │  │  ├─ pass1-planner.ts  # → TeacherNotes (verification gate, board_summary)
   │  │  │  │  ├─ pass2-stepper.ts  # JSONL stream → validated slide/step events
   │  │  │  │  ├─ jsonl-parser.ts   # incremental line parser (partial chunks, fences)
   │  │  │  │  ├─ step-guard.ts     # drop bad actions, assign `at`, language ratio, URL/citation strip, page checks, dedupe
   │  │  │  │  ├─ circle-inspect.ts # vision → findings JSON (inspect only, never narrates)
   │  │  │  │  ├─ qa-stream.ts      # fast chain → qa steps (RAG + findings + board_summary)
   │  │  │  │  └─ socratic.ts       # hint ladder + final-answer leak guard
   │  │  │  ├─ rag/retrieve.ts      # vector → keyword → page-order ladder (§4.6)
   │  │  │  ├─ speech/
   │  │  │  │  ├─ stt.ts            # Groq whisper; audio discarded immediately
   │  │  │  │  ├─ tts.ts            # Gemini PCM → WAV; content-hash LRU cache
   │  │  │  │  └─ wav.ts            # PCM16 24 kHz mono → WAV header; duration from byte length
   │  │  │  ├─ illustrations/illustrate.ts
   │  │  │  └─ lessons/
   │  │  │     ├─ lesson-store.ts   # CRUD, atomic claim (queued→ingesting), incremental protocol flush
   │  │  │     ├─ stream-hub.ts     # LessonStreamHub + QaStreamHub (replay buffer, TTL 10 min, abort after 90 s with 0 subscribers)
   │  │  │     ├─ lesson-runner.ts  # the pipeline in §4.3
   │  │  │     ├─ resolve-tts-text.ts
   │  │  │     └─ fixture-replay.ts
   │  │  ├─ lib/{hash.ts,png.ts,logger.ts,semaphore.ts,errors.ts}
   │  │  └─ fixtures/notes/{topic_explainer.json,socratic_helper.json,exam_prep.json}
   │  └─ test/
   │     ├─ helpers.ts
   │     ├─ pdf-validate.test.ts · sanitize.test.ts · health-auth.test.ts
   │     ├─ jsonl-parser.test.ts · step-guard.test.ts · socratic-leak.test.ts
   │     ├─ router.test.ts · rag-fallback.test.ts · tts-wav.test.ts
   │     └─ routes.test.ts · lessons-route.test.ts · qa-route.test.ts
   │
   └─ web/
      ├─ package.json               # next, react, react-dom, tailwindcss@4, @tailwindcss/postcss, framer-motion, lucide-react, katex,
      │                             # function-plot, roughjs, perfect-freehand, html-to-image, kokoro-js, @next/env,
      │                             # @supabase/ssr, @supabase/supabase-js, zod, @fontsource/{figtree,kalam,playfair-display,hind-siliguri}
      ├─ tsconfig.json
      ├─ next.config.ts             # loadEnvConfig(root), transpilePackages, poweredByHeader:false, static security headers
      ├─ postcss.config.mjs         # @tailwindcss/postcss
      ├─ middleware.ts              # per-request CSP nonce (§6.2) + Supabase session refresh
      ├─ vitest.config.ts
      ├─ scripts/copy-ort.mjs       # prebuild: copies onnxruntime-web wasm → public/ort/ (self-hosted; no CDN)
      ├─ public/{favicon.svg,og.png,ort/}
      └─ src/
         ├─ app/
         │  ├─ layout.tsx           # fonts, <WaterRippleProvider>, <AuthBootstrap/>, <html lang="en">
         │  ├─ globals.css          # @import "tailwindcss"; @theme tokens; paper + 22px dot grid; KaTeX css; reduced-motion
         │  ├─ error.tsx · not-found.tsx
         │  ├─ (marketing)/page.tsx # / dynamic hero (reads headers()/connection() for nonce); warms API (GET /health)
         │  ├─ (app)/
         │  │  ├─ new/page.tsx
         │  │  ├─ lesson/[lessonId]/page.tsx
         │  │  ├─ notebooks/page.tsx
         │  │  └─ print/[lessonId]/page.tsx
         │  └─ auth/callback/route.ts
         ├─ components/
         │  ├─ brand/BrandLogo.tsx  # size "sm|md|lg", variant "full|mark|wordmark"; CLS 0
         │  ├─ ripple/WaterRippleProvider.tsx
         │  ├─ hero/{FloatingHero.tsx,FloatingDoodles.tsx}
         │  ├─ whiteboard/
         │  │  ├─ Whiteboard.tsx · SlotFlow.tsx · ActionRenderer.tsx · SubViewSheet.tsx · PdfPageDrawer.tsx
         │  │  └─ slots/{TextSlot,LatexSlot,PlotSlot,VectorDiagramSlot,TimelineSlot,FlowchartSlot,FractionModelSlot,GeometrySlot,AnnotationLayer,CitationChip,CheckForUnderstanding,DiagnosticQuiz,IllustrationSlot}.tsx
         │  ├─ answer/NotesRail.tsx
         │  ├─ overlay/{CircleAskOverlay.tsx,capture-board.ts}
         │  ├─ tutor/{TutorStatus.tsx,CaptionBar.tsx,ChatLog.tsx,HintLadder.tsx}
         │  ├─ controls/{ModeSwitcher,LanguageSwitcher,RaiseHandButton,PauseButton,MicButton,TextQuestionDrawer,SpeedControl,VoicePicker,KokoroOptInDialog,ActionBar}.tsx
         │  ├─ layout/{DesktopLessonShell.tsx,MobileLessonShell.tsx,SlideSwiper.tsx}
         │  ├─ notebooks/{KeepLessonModal.tsx,NotebookShelf.tsx,SignInSheet.tsx}
         │  └─ print/RevisionSheet.tsx
         ├─ hooks/{usePlayback,useLessonStream,useSpeech,useRevealScheduler,useStt,useCircleAsk,useAuthSession,useReducedMotion}.ts
         ├─ lib/
         │  ├─ env.ts · prefs.ts · session-resume.ts · api-client.ts · sse-client.ts · supabase/{client.ts,server.ts}
         │  ├─ playback/effect-runner.ts
         │  ├─ tts/{controller.ts,plan.ts,driver.ts,browser-driver.ts,audio-driver.ts,kokoro.worker.ts,caption-driver.ts}
         │  ├─ layout/{slot-planner.ts,flowchart-layout.ts,timeline-layout.ts,vector-layout.ts,fraction-layout.ts,geometry-layout.ts,plot-config.ts}
         │  ├─ rough/{seed.ts,draw.ts}
         │  ├─ i18n/{index.ts,en.ts}
         │  └─ utils/{cn.ts,format.ts}
         ├─ styles/print.css
         └─ samples/index.ts
```

### Root `.env.example` Contract

```bash
# ===== Public (web) — readable in the browser =====
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_TURNSTILE_SITE_KEY= # blank => captcha bypassed (v1)

# ===== API only — NEVER prefix with NEXT_PUBLIC_ =====
NODE_ENV=development
HOST=0.0.0.0
PORT=4000
WEB_ORIGIN=http://localhost:3000 # exact origin, no trailing slash
TRUST_PROXY=false               # true on Render (behind its proxy)
SUPABASE_URL=
SUPABASE_ANON_KEY=              # user-scoped client (RLS applies)
SUPABASE_SERVICE_ROLE_KEY=      # read ONLY in config/env.ts + plugins/supabase.ts
SUPABASE_JWKS_URL=

GEMINI_API_KEY=
GROQ_API_KEY=

# Tier chains: "provider:model" entries tried IN ORDER; immediate failover on 429/503/timeout/413.
# provider ∈ gemini | groq. Split on the FIRST ":" only (model ids may contain "/" or ":").
LLM_STRONG_CHAIN=
LLM_FAST_CHAIN=
LLM_VISION_CHAIN=
EMBED_PROVIDER=gemini
EMBED_MODEL=
STT_PROVIDER=groq
STT_MODEL=
TTS_PROVIDER=gemini
TTS_MODEL=
TTS_VOICE_EN=
TTS_VOICE_BN=

# Optional illustrations (Cloudflare Workers AI). Blank/false => feature off, lessons unaffected.
ILLUSTRATIONS_ENABLED=false
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
ILLUSTRATION_MODEL=

# Guards
GLOBAL_DAILY_AI_CALL_CAP=1500
GLOBAL_DAILY_ILLUSTRATION_CAP=100
STRONG_MODEL_CONCURRENCY=2
INGEST_CONCURRENCY=1
DEMO_FIXTURE_FALLBACK=true
```

**Boot rules (`config/env.ts`):** a chain entry whose provider key is blank is dropped with an `ai.chain.skipped` warning; an empty strong/fast chain is a boot error unless `DEMO_FIXTURE_FALLBACK=true` (enables fixtures-only mode for keyless local dev/demo). A `groq` entry in `LLM_VISION_CHAIN` is a boot error. `SUPABASE_SERVICE_ROLE_KEY` is isolated to `config/env.ts` + `plugins/supabase.ts`.

### Dependency & Import Boundaries

- `@tutor/shared` → `zod` only. `web` and `api` import shared; never each other.
- Only `apps/api/src/plugins/supabase.ts` constructs a service-role client; only `config/env.ts` and that plugin mention `SUPABASE_SERVICE_ROLE_KEY` in production source (`apps/*/src`).
- Only `LatexSlot.tsx` uses `dangerouslySetInnerHTML`. Only `lib/prefs.ts` uses `localStorage`; only `lib/session-resume.ts` uses `sessionStorage`.
- No `process.env` outside `config/env.ts` (`api`) and `lib/env.ts` / `next.config.ts` (`web`).

---

## 2. Locked Zod Contracts (`/packages/shared`)

### 2.1 Constants & Token Estimator

- `SCHEMA_VERSION = "1.0"`
- `LIMITS`:
  - `PDF_MAX_BYTES`: target `10 * 1024 * 1024` (note: current workspace `packages/shared/src/constants.ts` has `20 * 1024 * 1024`), `PDF_MAX_PAGES_GUEST: 25`, `PDF_MAX_PAGES_USER: 60`, `OCR_MAX_PAGES_PER_LESSON: 20`, `MIN_TEXT_CHARS_PER_PAGE: 40`
  - `CHUNK_TARGET_TOKENS: 400`, `CHUNK_OVERLAP_TOKENS: 50`, `EMBEDDING_DIMS: 768`, `RAG_TOP_K: 4`, `RAG_MIN_SIMILARITY: 0.35`
  - `MAX_SLIDES: 10`, `MAX_STEPS_PER_SLIDE: 10`, `MAX_ACTIONS_PER_STEP: 4`, `MAX_SLIDE_PAGES: 6`
  - `SPEECH_TEXT_MAX: 280`, `TTS_TEXT_MAX: 400`, `PROMPT_MAX: 2000`, `QA_TEXT_MAX: 800`, `QA_MAX_STEPS: 5`
  - `QA_PNG_MAX_BYTES: 4 * 1024 * 1024`, `QA_PNG_MIN_DIM: 200`, `QA_PNG_MAX_DIM: 2400`
  - `STT_AUDIO_MAX_BYTES: 5 * 1024 * 1024`, `STT_AUDIO_MIN_MS: 300`, `STT_AUDIO_MAX_MS: 30_000`
  - `MAX_HINT_LEVEL: 3`, `BOARD_SUMMARY_MAX_TOKENS: 300` (char cap `1500` in current workspace), `ILLUSTRATION_SUBJECT_MAX: 80`, `TTS_RATE_MIN: 0.8`, `TTS_RATE_MAX: 1.5`
- `DAILY_QUOTAS`:
  - `guest`: `{ lessons: 3, qa: 30, ocr_pages: 20, tts_chars: 40_000, stt_seconds: 300, illustrations: 5 }`
  - `user`: `{ lessons: 20, qa: 200, ocr_pages: 120, tts_chars: 250_000, stt_seconds: 1_800, illustrations: 20 }`
- `estimateTokens(s)` (`/packages/shared/src/utils/tokens.ts`): ASCII ≈ 4 chars/token; non-ASCII (Bangla) ≈ 1.5 chars/token (`Math.ceil(ascii / 4 + other / 1.5)`).

### 2.2 Common Primitives (`schemas/common.ts`)

- `LanguageSchema`: `z.enum(["bn", "en", "banglish"])`
- `ModeSchema`: `z.enum(["topic_explainer", "socratic_helper", "exam_prep"])`
- `InkSchema`: `z.enum(["charcoal", "coral", "emerald", "muted"])`
- `UuidSchema`: `z.string().uuid()`
- `LocalIdSchema`: `/^[a-z][a-z0-9_]{0,47}$/`
- `PdfPageSchema`: `z.number().int().min(1).max(LIMITS.PDF_MAX_PAGES_USER)`
- `safeText(max, min = 1)`: trimmed string rejecting URLs, `data:` URIs, markdown links `](`, dangerous HTML tags (allow math `<`/`>` comparisons), control chars, and bidi overrides.
- `PlaybackPointerSchema`: `{ slide_index: 0..9, step_index: 0..9 }`.

### 2.3 The 12 Deterministic Canvas Actions (`schemas/canvas-actions.ts`)

Every action inherits `id: LocalIdSchema` and `at?: number` (`0..0.9`, assigned by `step-guard` per D26 before storage/SSE):

1. `write_text`: `text: safeText(240)`, `style: "heading" | "body" | "handwritten_note" | "problem_setup" | "exam_trap" | "final_answer"`, `highlight: boolean`
2. `render_latex`: `latex: string (1..300)`, `display: boolean`, `style: "plain" | "problem_setup" | "final_answer"`, `highlight: boolean`, `caption?: safeText(120)`
3. `plot_function`: `title?`, `functions` (`1..3`, `{ expr, label?, ink }`), `x_domain`, `y_domain?`, `points` (`0..6`), `show_grid`
4. `draw_vector_diagram`: `title?`, `space`, `vectors` (`1..8`, `{ id, label?, from, to, ink, line }`), `points` (`0..8`), `angles` (`0..3`)
5. `draw_timeline`: `orientation: "horizontal" | "vertical"`, `events` (`2..10`, chronological array order)
6. `draw_flowchart`: `direction: "TB" | "LR"`, `nodes` (`2..12`), `edges` (`1..20`)
7. `draw_fraction_model`: `title?`, `shape: "circle" | "bar"`, `models` (`1..3`, `{ id, numerator, denominator, recut_denominator?, label?, ink }`), `between: "none" | "equals" | "plus" | "minus" | "less_than" | "greater_than"`
8. `draw_geometry`: `title?`, `space`, `points` (`3..10`), `shapes` (`0..3`, triangle/polygon), `segments` (`0..8`), `marks` (`0..6`, `right_angle` | `angle_arc` | `equal_sides`)
9. `annotate_target`: `target_id`, `target_part?`, `kind: "highlight" | "underline" | "circle" | "arrow"`, `note?`
10. `source_citation`: `page: PdfPageSchema`, `snippet?: safeText(160)`
11. `check_for_understanding`: `prompt`, `response_kind: "free_text" | "choice" | "confirm"`, `choices?` (`2..4`, iff `choice`; no answer key sent to client — D7)
12. `diagnostic_quiz`: `intro?`, `questions` (exact length `2`, `choices` `3..4`, `correct_choice_id`, `explanation`, `trap_tag?`, `source_page?`)

### 2.4 Semantic Validators (`schemas/validators.ts`)

- `LATEX_DENY` blocks `\href`, `\url`, `\includegraphics`, `\input`, `\include`, `\write`, `\immediate`, `\csname`, `\def`/`\gdef`/`\edef`/`\xdef`/`\let`, `\newcommand`/`\renewcommand`/`\providecommand`, `\catcode`, `\html*`.
- `isSafeExpr(expr)` allows only `[0-9A-Za-z+\-*/^().,\s_]` and identifiers in `x, pi, e, sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, log, sqrt, abs`.
- `checkActionSemantics`: validates domains (`min < max`), non-zero vectors/segments, unique IDs per action, known edge/shape/mark references, `numerator <= denominator`, `recut_denominator` as larger multiple, perpendicular `right_angle` (`|cos| <= 0.02`), equal-length `equal_sides` (within 3%), non-degenerate triangles, `check_for_understanding` choice parity, and valid `diagnostic_quiz` choice refs.
- `checkStep`: unique action IDs per step; `wait_for_student === true` iff step ends with `check_for_understanding` or `diagnostic_quiz` (and any blocking action must be last).

### 2.5 Lesson Protocol (`schemas/lesson-protocol.ts`)

- `TeacherNotesSchema` (Pass 1, server-only in `lesson_private`): `core_objective`, `board_summary` (validated `<= LIMITS.BOARD_SUMMARY_MAX_TOKENS`), `worked_solution` (steps + `final_answer` + `verification` enum `independent_resolve | back_substitution | dimensional_check | source_cited`), `likely_misconceptions`, `exam_traps`, `source_pages_used`.
- `LessonProtocolSchema` (`superRefine(checkProtocol)`): unique slide/step/action IDs, all `at` values present (D26), `annotate_target` only references earlier actions, `source_citation` requires `pdf` source and page in `source_pages` / `source_pages_used`, `exam_prep` ends with one `diagnostic_quiz` as final action (disallowed elsewhere), `socratic_helper` requires `>= 1` `check_for_understanding` (other modes `<= 2`).
- `PublicLessonProtocolSchema`: `LessonProtocolBaseSchema.omit({ teacher_notes: true }).superRefine(checkProtocol)`.
- Pass 2 JSONL wire schemas: `Pass2SlideLineSchema`, `Pass2StepLineSchema`. Q&A wire schemas: `QaStepLineSchema` (disallows blocking + `annotate_target`), `QaModelMetaLineSchema`.

### 2.6 Design Tokens & Ink Map (`design-tokens.ts`)

- `TOKENS`: `paper: "#FAF7F2"`, `dotGrid: "#E2DCD2"`, `dotSpacingPx: 22`, `card: "#FFFFFF"`, `border: "#E8E2D8"`, `ink: "#141722"`, `inkMuted: "#646A78"`, `coral: "#D9534F"`, `emerald: "#1E8E5A"`, `marker: "#FDE047"`, `amber: "#F59E0B"` (reserved for Raise Hand CTA).
- `STYLE_INK`: maps styles (`heading`, `body`, `handwritten_note`, `problem_setup`, `exam_trap`, `final_answer`, `plain`) to token hex colours.

### 2.7 & 2.8 API & SSE Contracts (`schemas/api.ts`, `schemas/sse.ts`)

- `ErrorCodeSchema`: `validation_failed | unauthorized | forbidden | not_found | conflict | pdf_invalid | pdf_too_large | pdf_too_many_pages | pdf_encrypted | pdf_unsafe | image_invalid | audio_invalid | rate_limited | quota_exceeded | capacity | ai_unavailable | ai_invalid_output | generation_failed`.
- `SseEventSchema`: `lesson.status`, `lesson.meta` (includes `fixture: boolean`), `slide`, `step`, `lesson.done`, `qa.accepted`, `qa.step`, `qa.done`, `error`, `ping`.

### 2.9 API Surface

All `/v1/*` routes require `Authorization: Bearer <Supabase JWT>` (guest or permanent user). Request/params/query/response schemas use `fastify-type-provider-zod`.

| Route | Request | Response | Per-IP limit | Quota counter |
|---|---|---|---|---|
| `GET /health[?deep=1]` | — | `HealthResponseSchema` | 60/min | — |
| `POST /v1/lessons` | `CreateLessonFieldsSchema` (+ optional `pdf`) | `CreateLessonResponseSchema` | 5/min | `lessons`, `ocr_pages` (at ingest) |
| `GET /v1/lessons/:lessonId` | params `uuid` | `LessonDetailResponseSchema` | 60/min | — |
| `DELETE /v1/lessons/:lessonId` | params `uuid` | `DeleteLessonResponseSchema` | 20/min | — |
| `GET /v1/lessons/:lessonId/stream` | header `Last-Event-ID`? | SSE `lesson.*`, `slide`, `step`, `error`, `ping` | 10/min | — |
| `GET /v1/lessons/:lessonId/pages/:page` | params | `image/png` (private cache) | 60/min | — |
| `GET /v1/lessons/:lessonId/illustrations/:slideIndex` | params | `image/webp` or `404 not_found` | 30/min | `illustrations` (cache miss only) |
| `POST /v1/qa` | `QaRequestMetaSchema` (`json \| multipart`) | SSE `qa.*`, `error`, `ping` | 20/min | `qa` |
| `POST /v1/stt` | multipart `meta` + `audio` | `SttResponseSchema` | 20/min | `stt_seconds` |
| `POST /v1/tts` | `TtsRequestSchema` | `audio/wav` | 60/min | `tts_chars` (cache miss only) |
| `POST /v1/demo/:slug` | `slug ∈ topic_explainer \| socratic_helper \| exam_prep` | `CreateLessonResponseSchema` (`status: ready`) | 10/min | none |

Body limits: JSON `64 KB` · `/v1/qa` multipart `4.5 MB` · `/v1/stt` `5.5 MB` · `/v1/lessons` multipart `10.5 MB` (raise if keeping 20 MB limit in `constants.ts`).

---

## 3. Supabase SQL & RLS Schema

### Guest Model (D5 / D6)

1. App boot → no session → `signInAnonymously({ options: { captchaToken } })` (`captchaToken` omitted when Turnstile key is blank — D24).
2. Guests use lessons & Q&A, cannot create `notebooks` (RLS blocks `is_anonymous=true`).
3. Keep-lesson modal:
   - New identity (`updateUser({ email })` / `linkIdentity()`): upgrades user **in place** (same `uid`, `is_anonymous` flips to `false`, zero data migration).
   - Existing account conflict: UI prompts confirmation to sign in cleanly (abandoning guest lessons).
   - Permanent user picks a shelf (`revise_before_test | still_confusing | custom`) and updates `lessons.notebook_id` + `kept_at` via column-limited grant.

### Schema & Migration Specifications (`0001`–`0006`)

- **`0001_extensions_enums.sql`:** `vector` extension (`extensions` schema); enums `lesson_mode`, `lesson_language`, `lesson_status`, `notebook_shelf`, `qa_input_kind`, `chunk_source`.
- **`0002_tables.sql`:**
  - `profiles` (`id`, `display_name`, `ui_language`, `preferred_lesson_language`, `created_at`)
  - `notebooks` (`id`, `owner_id`, `subject`, `shelf`, unique `(owner_id, subject, shelf)`)
  - `lessons`:
    - **v1.0.1 Fix #1:** `constraint lessons_pdf_requires_path check (source_kind <> 'pdf' or pdf_storage_path is not null)`. `pdf_page_count` starts `NULL` on `POST /v1/lessons` insert (`status = 'queued'`) and is populated by worker-thread `pdfjs` in ingest step 1 (before any page renders or `source_citation` validation).
    - Target v1.0 columns also include `illustrations boolean not null default false`.
  - `lesson_private` (server-only, RLS on, zero policies/grants): `teacher_notes`, `socratic_state`, `planner_fingerprint`.
  - `lesson_chunks`: nullable `embedding extensions.vector(768)` (`0006_chunks_nullable_embedding.sql` guarantees `drop not null`), `embed_model text` with constraint `chunks_embedding_has_model check (embedding is null or embed_model is not null)`, `fts tsvector generated always as (to_tsvector('simple', content)) stored`. Prefer lesson-scoped exact btree scan over global HNSW to avoid post-filter starvation across tenants (D15).
  - `qa_logs`: stores `snapshot_meta` JSON only — PNGs are never stored (D22); `answer_steps`, `answer_meta`, `retrieval`, `cited_pages`, `model_trace`, unique `(owner_id, request_id)`.
  - `usage_counters`: `(owner_id, day)` primary key tracking `lessons`, `qa`, `ocr_pages`, `tts_chars`, `stt_seconds`, `illustrations`.
- **`0003_functions_triggers.sql`:** `set_updated_at()`, `handle_new_user()`, `enforce_lesson_notebook_owner()`, `match_lesson_chunks(p_lesson_id, p_query_embedding, p_embed_model, p_match_count, p_min_similarity)` (`SECURITY INVOKER`), `search_lesson_chunks_keyword(p_lesson_id, p_terms, p_match_count)` (with `lesson_chunks_in_page_order` fallback), `bump_usage(...)` (`SECURITY DEFINER`).
- **`0004_rls_grants.sql`:** Revoke default public/anon/authenticated privileges (`alter default privileges ... revoke all`); grant owner-only `SELECT` (and safe column `UPDATE` on `profiles` and `lessons`); block `notebooks` insert when `is_anonymous = 'true'`; API-only `INSERT`/`DELETE` on `lessons` (D23); `lesson_private` has zero policies and zero grants.
- **`0005_storage.sql`:** Private bucket `lesson-pdfs` (`public = false`, allowed MIMEs `application/pdf`, `image/png`, `image/webp`); storage objects accessed strictly via API service role (`{root_lesson_id}/source.pdf`, `{root_lesson_id}/pages/{n}.png`, `{lesson_id}/illustrations/{prompt_sha256}.webp`).

---

## 4. 2-Pass $0 AI Pipeline & Failover

### 4.1 Tiers, Chains & Provider Contract

- Plain `fetch` only for Gemini (`x-goog-api-key`) and Groq (`Authorization: Bearer`); zero LLM tool/function declarations (`S-13`, enforced by ESLint).
- Adapter reasoning settings minimize latency/tokens: Groq `gpt-oss*` (`reasoning_effort: "low"`, `include_reasoning: false`), Groq `qwen*` (`reasoning_format: "hidden"`), Gemini (minimum thinking budget supported). Verify live payloads with `verify:models`.
- **Router (`router.ts`):**
  - Walk chain in order; skip entries with open circuit breaker or missing API key; vision roles require `vision: true`.
  - Failover immediately (`FAILOVER_KINDS`: `rate_limited`, `unavailable`, `timeout`, `too_large`, `unsupported`). `bad_request` never fails over (`generation_failed`).
  - Circuit breaker per `(provider, model)`: 3 failures → open 60 s; `429` honours `Retry-After` up to 60 s.
  - `generateObject`: JSON mode + Zod parse + 1 repair retry with Zod error feedback before failover.
  - Mid-stream failover: next chain entry receives continuation prompt with validated steps so far (`<= 1.5k` tokens) + `continue_after`; `step-guard` drops duplicate IDs.
  - Escalation (`R7`): 1 escalation per request to `strong` tier (non-stream replay) after 2 validation failures on `fast` tier.
  - Concurrency & budget caps: `STRONG_MODEL_CONCURRENCY`, `GLOBAL_DAILY_AI_CALL_CAP`, `AbortSignal` timeouts, automatic golden fixture fallback when all chains fail and `DEMO_FIXTURE_FALLBACK=true`.

### 4.2 Exact Routing Table

| # | Role | Tier / Chain | Max In / Input Cap | Output | Max Out Tok | Temp | Timeout |
|---|---|---|---|---|---|---|---|
| R1 | `planner` | `strong` | Sanitized chunks (≤ 12k tok), prompt, mode, lang | `TeacherNotesSchema` | 3,000 | 0.2 | 60 s |
| R2 | `ocr_vision` | `vision` (Gemini only) | ≤ 4 page PNGs (long edge ≤ 1568 px) | `{pages:[{page,text,confidence}]}` | 6,000 | 0.0 | 45 s/batch |
| R3 | `circle_inspect` | `vision` | Downscaled PNG, slide JSON to pointer, question | Inspection JSON (`circled_target_ids`, etc.) | 400 | 0.1 | 25 s |
| R4 | `stepper` | `fast` (stream) | Full `teacher_notes`, mode rules, ≤ 4k tok excerpts | JSONL slide/step lines | 6,500 | 0.4 | 12 s first / 60 s total |
| R5 | `qa_stream` | `fast` (stream) | Question, pointer slide, `board_summary`, RAG top-4, R3 | JSONL ≤ 5 step + 1 meta | 1,200 | 0.4 | 30 s |
| R6 | `socratic_followup` | `fast` (stream) | Reply, `worked_solution`, misconceptions, hint state | JSONL 1–2 step + meta | 700 | 0.3 | 20 s |
| R7 | `escalation` | `strong` | Same as failed R4/R5/R6 role (non-stream) | Role schema | Role cap | 0.2 | 30 s |
| R8 | `embedding` | `embed` (single model) | ≤ 64 texts/batch | 768-d vectors | — | — | 20 s |
| R9 | `stt` | `stt` (Groq whisper) | Audio ≤ 30 s, ≤ 5 MB | Transcript + confidence | — | — | 15 s |
| R10 | `tts_server` | `tts` (Gemini TTS) | Server-resolved text ≤ 400 chars | PCM16 24 kHz → WAV | — | — | 20 s |
| R11 | `illustration` | Cloudflare Workers AI | Fixed server prompt + subject | Image → 768 px WebP | — | — | 20 s |

### 4.3 Lesson Pipeline

1. `POST /v1/lessons` → validate bytes/size → upload PDF to Storage → insert `lessons(status='queued', pdf_page_count=null)` → `201 { lesson_id, stream_path }`.
2. `GET /v1/lessons/:id/stream` → atomic claim `UPDATE lessons SET status='ingesting' WHERE id=$1 AND status='queued' RETURNING` (or attach to `LessonStreamHub` / replay stored `protocol`).
3. `ingest`: worker-thread `pdfjs` extracts page count (persisted to `lessons.pdf_page_count`, guest/user limit checked) + text layer; pages `< 40` chars marked `needs_ocr` (`INGEST_CONCURRENCY=1`).
4. `ocr`: `R2` batches (`<= 4` PNGs, max `20` pages/lesson).
5. `sanitize`: NFKC, strip unsafe control/bidi chars (preserve Bangla ZWJ/ZWNJ), injection heuristics, `<untrusted_document>` spotlight tags.
6. `embed`: ~400 tok chunks / 50 overlap per page → `R8` → store in `lesson_chunks` (`embedding = NULL` on failure; never fails lesson).
7. `plan`: `R1` → `TeacherNotes` (`+ board_summary`) → `lesson_private` (`status='planning'`).
8. `steps`: `R4` JSONL → parse → Zod → `step-guard` → flush slide-by-slide → `LessonStreamHub` → SSE.
9. `done`: validate complete `PublicLessonProtocol`, set `status='ready'`, emit `lesson.done`. Prompt-only lessons skip steps 3–6. Abort generation only after 90 s with zero subscribers.

### 4.4 SSE Protocol & Pass 2 JSONL Contract

- Headers: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-store, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`.
- Monotonic `id: <seq>`; `ping` every 15 s; max 2 concurrent streams/owner; `Last-Event-ID` replays hub buffer or ready DB protocol.
- `jsonl-parser.ts` strips accidental markdown fences and emits parsed JSON objects; `step-guard.ts` drops bad actions while salvaging valid steps, fills `at` across `(0, 0.8]`, checks language script ratios (`bn >= 70%`, `en >= 90%`, `banglish` has Bangla script without romanised heuristics), strips raw citation markers from `speech_text`, enforces cited pages `∈ source_pages_used`, deduplicates step IDs on continuation, and runs the Socratic final-answer leak guard.

### 4.5 Speech: 3-Tier TTS, STT & Sync Clock

- **TTS (`SpeechController` singleton, I-1):** Tier 1 Browser `speechSynthesis` (`en-US`/`bn-BD`, 4 s start timeout) → Tier 2 Kokoro-JS (opt-in `en` Web Worker, self-hosted `public/ort/` WASM/WebGPU, 15 s start timeout) → Tier 3 Server WAV (`POST /v1/tts`, content-hash in-memory LRU cache ≤ 50 MB, quota bumped on cache miss only, 12 s start timeout) → Fallback Caption timer (`clamp(chars / cps / rate, 2s, 25s)`, 1 s start timeout). Watchdog forces ended at `1.5 × estimated + 3 s`.
- **STT (`useStt`):** Mic active only in `LISTENING_QA` / `WAITING_SOCRATIC_INPUT` (`I-2`); editable transcript before submit; Groq Whisper (`R9`); audio buffer discarded immediately.

### 4.6 RAG Ladder, Illustrations & Mode Behaviour

- **RAG ladder (`rag/retrieve.ts`):** `1: vector` (`match_lesson_chunks` matching `EMBED_MODEL`) → `2: keyword` (sanitized terms `[\p{L}\p{M}\p{N}]+`, `>= 3` chars, stop-words dropped, `<= 12` → `search_lesson_chunks_keyword`) → `3: page_order` (slide `source_pages` else `teacher_notes.source_pages_used`) → `none` (`grounded_in_source = false` badge).
- **Modes:** `topic_explainer`, `socratic_helper` (3-rung hint ladder persisted in `lesson_private.socratic_state`, confirm dialog + hint level ≥ 1 required before `reveal_solution`), `exam_prep` (RAG-first, coral `exam_trap` notes, 2-question `diagnostic_quiz`).

### 4.7 Socratic Final-Answer Leak Guard

- Normalises `worked_solution.final_answer` (NFKC, strip spaces, unify Bangla/ASCII digits, minus/dash forms) and checks Q&A / Socratic reply `speech_text`, canvas text/LaTeX, and `board_summary`. On leak: regenerate once with stricter instruction, else substitute a generic level-appropriate hint.

### 4.8 Degradation Matrix & Free-Tier Budget

- Circuit-broken/429/503 providers fail over immediately; total chain outage replays golden fixtures (`DEMO_FIXTURE_FALLBACK=true`); embedding outages fall back cleanly to keyword/page-order RAG; missing OCR or STT falls back to text input; server TTS falls back to caption timer; Render sleeps are mitigated via landing-page `/health` warmup and 5-day `keepalive.yml` cron.

---

## 5. Pure Playback & Raise Hand State Machine

Pure reducer in `@tutor/shared/playback/machine.ts`: `reducePlayback(ctx, event) => { ctx, effects[] }`. Implements 9 states (no `PAUSED`/`PAUSE`/`UNPAUSE`), using `resumePointer`/`resumeEnd`, `FLUSH_STEP` with optional `qaStep`, and epoch fencing.

### 5.1 Contract Types (`playback/types.ts`)

- `PLAYBACK_STATES`: `IDLE`, `TEACHING`, `HAND_RAISED_FINISHING_STEP`, `CIRCLING_ANNOTATE`, `LISTENING_QA`, `ANSWERING_QA`, `WAITING_SOCRATIC_INPUT`, `RESUMING`, `COMPLETED`.
- Helper functions:
  - `key(p)` = `${p.slide_index}:${p.step_index}`
  - `isBuffered(ctx, p)` = `ctx.bufferedSteps[p.slide_index] > p.step_index`
  - `nextOf(ctx, p)`: `(slide, step+1)` if buffered → else `(slide+1, 0)` if `bufferedSteps[slide+1] > 0` → else `END` if `streamDone` → else `UNKNOWN`.
  - `awaitedAfter(ctx)` = `ctx.resumePointer ?? ctx.pointer`.

### 5.2 State Transitions (`42 transitions: T1–T37 + T8b, T27b`)

Key v1.0.1 safety rules:
- **T4 (`TEACHING` + `STEP_AUDIO_ENDED` with `key(pointer) ∈ waitSteps`):** enters `WAITING_SOCRATIC_INPUT`, emits `FLUSH_STEP`, `PERSIST_PROGRESS`, `OPEN_QA_PANEL`, `ENABLE_MIC`, sets `qaContext = 'socratic_reply'`, `returnTo = 'WAITING_SOCRATIC_INPUT'`, and sets **`resumePointer ??= pointer`**.
- **T32 / T33 / T34 (`RESUMING` + `RESUME_BRIDGE_ENDED` with valid epoch):** evaluates **`t = nextOf(awaitedAfter(ctx))`**, advancing cleanly to next buffered `TEACHING` step (`T32`), `starved = true` (`T33`), or `COMPLETED` (`T34`), while clearing `resumePointer = null` and `resumeEnd = false`.
- **T8 / T8b:** Raising hand during speech enters `HAND_RAISED_FINISHING_STEP` with zero `CANCEL_AUDIO_AND_TIMERS` (`I-3`). Raising hand while `starved` goes straight to `LISTENING_QA` (`T8b`).
- **T17 / T18 / T19:** `SNAPSHOT_RESULT { ok }` is accepted in `CIRCLING_ANNOTATE` while `snapshot === "capturing"`.
- **T22–T29 (`ANSWERING_QA`):** Streams/plays one `qa_step` at a time (`qaPlaying`); follow-up `RAISE_HAND` finishes the active Q&A step (`T27`) unless none is speaking (`T27b`); `QA_FAILED` returns to `returnTo` and emits `SHOW_QA_ERROR` (`T29`).

### 5.4–5.6 Invariants & Edge Rules

- **I-1:** One `SpeechController`, one active driver, one `<audio>` singleton.
- **I-2:** Mic enabled only in `LISTENING_QA` / `WAITING_SOCRATIC_INPUT` when `audioStatus === 'idle'`.
- **I-3:** Raise Hand never cuts speech (`CANCEL_AUDIO_AND_TIMERS` only from `SEEK` / unmount).
- **I-4:** Main board is derived from `(pointer, revealedActionIds)`; Q&A sub-view is an isolated layer.
- **I-5:** Resume anchor written once (`??=`); synced to `session-resume.ts` + DB `progress_*`.
- **I-6:** Epoch / `snapshotSeq` fencing drops stale callbacks (`SEEK` increments `epoch`).
- **I-7:** At most one `PLAY_*` per transition; `PLAY_STEP` never emits while `qaPlaying`.
- **R-01–R-24 & §5.6 Sync Rules:** Monotonic progress `[0,1]`, `FLUSH_STEP` idempotently finishes remaining actions before dispatching `STEP_AUDIO_ENDED`, hidden tab catch-up via `performance.now()`, rate/voice changes apply from next step start.

---

## 6. Security & Verification Checklist

### 6.1 ESLint Rules (`eslint.config.mjs`)

| ID | Scope | Rule | Why |
|---|---|---|---|
| L-01 | `apps/web/**` except `LatexSlot.tsx` | `dangerouslySetInnerHTML` forbidden (plus `innerHTML`/`outerHTML`/`insertAdjacentHTML` everywhere) | S-34 |
| L-02 | `apps/web/**` except `lib/prefs.ts` & `lib/session-resume.ts` | Forbid `localStorage` / `sessionStorage` | S-35 / L-02 |
| L-03 | `apps/**/src/**` & `packages/**` except `config/env.ts`, `plugins/supabase.ts` | Forbid `SUPABASE_SERVICE_ROLE_KEY` / `serviceRoleKey` (exempt test fixtures in `apps/api/test/**` and `eslint.config.mjs`) | S-42 |
| L-04 | `apps/api/**` except `config/env.ts`; `apps/web/**` except `lib/env.ts`, `next.config.ts` | Forbid `process.env` | Env isolation |
| L-05 | `packages/shared/src/**` | Forbid Node/DOM globals & UI/server imports | Reducer purity (D3) |
| L-06 | `apps/web/**` | Forbid `redux`, `zustand`, `jotai`, `recoil`, `three`, `vue`, `astro`, `@tutor/api` | D16 / D30 |
| L-07 | `apps/api/**` | Forbid `@tutor/web`, `react`, `next` | D1 |
| L-08 | `apps/api/src/services/ai/providers/**` | Forbid tool/function-calling keys (`tools`, `tool_choice`, `functions`, `toolConfig`, etc.) | S-13 |
| L-09 | `apps/**/src/**` except `*.test.*` | Forbid hardcoded model prefixes (`gemini-`, `openai/`, `qwen/`, `llama-`, `@cf/`, `whisper-`) | D17 |
| L-10 | Whiteboard/layout/rough dirs | Forbid `Math.random()` | D8 determinism |
| L-11 | `apps/api/src/**` | `no-console` (use `pino`) | S-43 |
| L-12 | All TS | Type-safety checks (`no-floating-promises`, `no-misused-promises`, `no-explicit-any`, `no-non-null-assertion`, `eqeqeq`) | Correctness |
| L-13 | `apps/web/**` | `react-hooks/*` & `@next/next/*` | React 19 / Next 15 |

### 6.2 Web Headers & Nonce CSP (`middleware.ts`, Audit Fix #4)

- Per-request 16-byte base64 nonce on `x-nonce`; Supabase session refresh; `default-src 'self'`, `script-src 'self' 'nonce-{n}' 'strict-dynamic' 'wasm-unsafe-eval'` (`+ 'unsafe-eval'` in dev only), self-hosted `public/ort/` for Kokoro, `img-src 'self' data: blob:`, `connect-src` restricted to `'self'`, API origin, Supabase origin, HF weights, and optional Turnstile.
- **Dynamic rendering guard (Fix #4):** Any Next.js 15 route relying on per-request nonces (including `/`) must opt out of static prerendering (via `await connection()` or reading `headers()`) so HTML `<script nonce>` always matches the response CSP header.
- Static headers in `next.config.ts`: `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=()`, `poweredByHeader: false`.

### 6.3–6.6 Controls Overview

- **S-30 / S-33 / S-23:** Exact `WEB_ORIGIN` CORS, Helmet `default-src 'none'; frame-ancestors 'none'`, `no-store` cache default, 120/min/IP + per-route + per-owner rate limits, 1-hop `TrustProxyFunction` `(_address, hop) => hop === 0` when `TRUST_PROXY=true`.
- **S-01–S-07:** PDF magic bytes `%PDF-1.0..1.7|2.0`, size & page caps, `%%EOF` in tail 2 KB, `#XX` escape decoding before `/Encrypt` & dangerous token scan, `worker_thread` isolation (`env: {}`, memory limits, 30 s timeout, `4 MP` raster cap), UUID-only storage paths, ownership-checked PNG endpoint returning `404` on miss.
- **S-10–S-16:** NFKC + control/bidi sanitization preserving Bangla conjuncts, nonced `<untrusted_document>` spotlighting, hard-wrap injection detection (`injection_suspected`), zero tools (`L-08`), Zod output guards, `teacher_notes` server-only + Socratic leak guard.
- **S-20–S-29:** Asymmetric JWKS `jose` auth (`sub`, `is_anonymous`), RLS user-scoped reads + ownership checks (`404` not `403`), fail-closed `bump_usage` quotas (`503` on RPC error), in-memory PNG validation/re-encoding (`sharp`), idempotent `(owner_id, request_id)` Q&A logs, full DB + Storage prefix cascade on `DELETE /v1/lessons/:id`.

### 6.7 Secrets, Error Hygiene & CI Gates

- **S-43 Log Redaction (restored complete list):** Pino `redact.paths` must strip `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `headers.authorization`, `headers.cookie`, `*.authorization`, `*.cookie`, `*.apiKey`, `*.api_key`, `*.token`, `*.jwt`, `*.password`, `SUPABASE_SERVICE_ROLE_KEY`, request/response bodies for `/v1/qa`, `/v1/stt`, `/v1/lessons`, prompts (`prompt`, `*.prompt`), transcripts (`transcript`, `*.transcript`), `question_text`, `snapshot`, and `teacher_notes`.
- **S-44 / S-45 / S-47 / S-48:** Generic `ApiErrorSchema` responses (`err.internal` mapped to `generation_failed` on unknown 500s), `gitleaks`, `.env` git-ignored, lockfile + `pnpm audit --prod`, `pnpm-workspace.yaml` `allowBuilds` (`esbuild`, `sharp`, `@napi-rs/canvas`).
- **CI Grep Gates (`ci.yml`, with Fix #3 applied):**

```bash
grep -rIn "SUPABASE_SERVICE_ROLE_KEY" apps/web packages --include=*.ts --include=*.tsx
grep -rIEn "backdrop-(blur|filter)" apps/web/src
grep -rIEln "(AIza[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z]{20,}|sb_secret_|service_role)" apps/web/.next
grep -rIn "teacher_notes" apps/api/src/routes apps/web/src
grep -rIn "#F59E0B\|TOKENS.amber\|amber" apps/web/src --include=*.ts --include=*.tsx --include=*.css | grep -Ev "RaiseHandButton|globals\.css"
```

### 6.8 Verification & Deploy Targets

- Root checks after each module: `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
- API checks: `pnpm --filter @tutor/api verify:models`, `smoke:lessons`, `smoke:lessons -- --live`.
- Supabase config: Anonymous Sign-Ins ON, Manual Linking ON, Captcha OFF (v1), migrations `0001`–`0006` pushed, `lesson-pdfs` private.
- Deploy targets: Render Free (`render.yaml`, `HOST=0.0.0.0`, `TRUST_PROXY=true`, `/health` check), Vercel/Netlify Free (`apps/web`, `NEXT_PUBLIC_*` only), `keepalive.yml` every 5 days (`GET {API}/health?deep=1`).

---

## Appendix A — 7-Module Build Map

| Module | Dates | Scope | Exit Criteria |
|---|---|---|---|
| **M1 Foundation** | Dec 6–8 | Monorepo, `@tutor/shared`, env + chains, migrations `0001`–`0006`, API skeleton (`errors`, `security`, `auth`, `rate-limit`, `supabase`, `quota`, `sse`, `health`), `verify:models` | `typecheck`, `lint`, `test` green; RLS rules verified; live chains pinned |
| **M2 Ingestion & RAG** | Dec 9–10 | PDF validate/worker/extract, OCR hook, sanitize, chunk, embed, retrieve ladder, page-render route | PDF/sanitize/auth tests green; real worker + sharp + server smoke test green |
| **M3 AI Engine & Streaming** | Dec 11–14 | Providers, router/breaker/continuation, Pass 1, Pass 2 JSONL + `step-guard`, hub/replay, socratic guard, fixture fallback, `/v1/lessons*`, `/v1/demo` | `smoke:lessons` streams valid `PublicLessonProtocol` for all 3 modes; failover tests green |
| **M4 Whiteboard & Visual System** | Dec 15–17 | Tokens, `@theme`, fonts, `BrandLogo`, `SlotFlow` + all 12 slots, hero + ripple, shells, `/`, `/new` | All 12 actions render deterministically from fixtures at 375 px & 1440 px |
| **M5 Playback & Voice** | Dec 18–20 | Reducer wiring, `SpeechController` (browser → Kokoro → server WAV → caption), reveal scheduler, pause, STT, `/v1/stt`, `/v1/tts` | All 44 transitions (`T1`–`T42` + `T8b`, `T27b`) + `R-01`–`R-24` green; zero audio deadlock |
| **M6 Raise Hand, Q&A & Socratic** | Dec 21–22 (freeze) | `/v1/qa`, Circle & Ask overlay/capture, sub-view, hint ladder UI, leak guard wiring | Live text/voice/circle Q&A; Socratic leak tests green |
| **M7 Accounts, Notebooks, Print & Ship** | Dec 23–25 | Keep-lesson modal + in-place upgrade, `/notebooks`, `/print/[lessonId]`, delete route, optional illustrations, i18n (`en`), CSP/headers audit, deploy, keep-alive | §6 fully verified; cold-start 3-mode demo live |

## Appendix B — Cut Line (if behind schedule)

Cut in this order:
1. Illustrations (Cloudflare)
2. Kokoro tier
3. `/print` polish
4. Notebook shelf customisation (keep two fixed shelves)
5. Circle & Ask → fall back to text/voice Q&A only

**Never cut:** security controls (§6), fixtures fallback, state machine invariants, caption-timer fallback.

---

## Appendix C — Add-On Modules (v1.0.1+)

- **Safe Tool-Calling Loop (Pass 1 & Q&A only):** Schema and max-3-hop execution loop (`services/ai/tools/registry.ts` + `verify-math.ts`) for 4 read-only tools (`search_lesson_pdf`, Gemini native `google_search` grounding, `verify_math`, and `request_illustration`), keeping Pass 2 (`pass2-stepper.ts`) strictly tool-free JSONL streaming. Native `google_search` grounding is disabled whenever untrusted PDF text is in context (or strictly fenced with spotlighting), returning verified grounding links for citation chips.
- **Cloudflare Workers AI Illustration Service:** `services/illustrations/illustrate.ts` calls `@cf/black-forest-labs/flux-2-klein-4b` via `multipart/form-data` (`FormData`: `prompt`, `width`, `height`), falling back to `@cf/black-forest-labs/flux-1-schnell`, compressing to WebP with `sharp`, and caching in Supabase Storage by prompt SHA-256 hash; degrades gracefully when unset.
- **Optional `gemini-4-live` Live Voice Q&A Module:** Authenticated backend endpoint/proxy skeleton (`routes/live-voice.ts`) for opt-in real-time voice conversation mode (never exposing `GEMINI_API_KEY` to the browser), gated behind `ENABLE_GEMINI_LIVE=false` by default and isolated from deterministic slide playback.

*End of ARCHITECTURE.md v1.0.1*
