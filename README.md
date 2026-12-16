# MyMenota

Modules 1–2 monorepo: root configuration, `@tutor/shared` (Zod contracts + pure playback state machine), Supabase SQL migrations (`0001`–`0006`), and `@tutor/api` (Fastify API skeleton, security/auth/rate-limit/quota/SSE plugins, worker-isolated PDF validation/extraction/sanitization/chunking/rendering, and RAG retrieval).

## Setup & Verification

1. Enable **Anonymous Sign-Ins** in Supabase (**Authentication → Sign In / Providers → Allow anonymous sign-ins**; use asymmetric JWKS signing keys, not legacy HS256).
2. Run migrations `supabase/migrations/0001_extensions_enums.sql` through `0006_chunks_nullable_embedding.sql` in order in the Supabase SQL Editor (or `supabase db push`).
3. Copy `.env.example` to `.env` with fresh rotated credentials (never commit `.env`).
4. Run checks from the repository root:

```bash
pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

5. Optional local API dev server:

```bash
pnpm --filter @tutor/api dev
```
