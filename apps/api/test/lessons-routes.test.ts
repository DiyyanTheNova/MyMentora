// ---- Path: /apps/api/test/lessons-routes.test.ts ----
import { generateKeyPair, exportJWK, SignJWT, createLocalJWKSet } from "jose";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LessonDetailResponseSchema } from "@tutor/shared";
import { buildApp } from "../src/app";
import { computePlannerFingerprint } from "../src/services/lessons/lesson-store";
import { loadEnv } from "../src/config/env";
import { createLogger } from "../src/lib/logger";
import type { ChatProvider, Usage } from "../src/services/ai/provider";
import { createAiRouter } from "../src/services/ai/router";

interface StoredRow extends Record<string, unknown> {
  id: string;
}

function createFakeSupabase(): SupabaseClient {
  const tables = new Map<string, Map<string, StoredRow>>();
  const getTable = (name: string): Map<string, StoredRow> => {
    let t = tables.get(name);
    if (!t) {
      t = new Map<string, StoredRow>();
      tables.set(name, t);
    }
    return t;
  };

  const makeQuery = (tableName: string) => {
    const filters: Array<(r: StoredRow) => boolean> = [];
    let pendingInsert: StoredRow | null = null;
    let pendingUpdate: Record<string, unknown> | null = null;
    let countHead = false;

    const execute = async (): Promise<{
      data: StoredRow | StoredRow[] | null;
      error: null;
      count?: number;
    }> => {
      const table = getTable(tableName);
      if (pendingInsert) {
        const now = new Date().toISOString();
        const stored: StoredRow = {
          notebook_id: null,
          source_lesson_id: null,
          title: "",
          user_prompt: null,
          pdf_storage_path: null,
          pdf_sha256: null,
          pdf_page_count: null,
          protocol: null,
          progress_slide: 0,
          progress_step: 0,
          error_code: null,
          model_trace: {},
          kept_at: null,
          created_at: now,
          ...pendingInsert,
        };
        table.set(stored.id, stored);
        return { data: stored, error: null };
      }

      const matched = [...table.values()].filter((r) => filters.every((fn) => fn(r)));

      if (pendingUpdate) {
        const updated: StoredRow[] = [];
        for (const r of matched) {
          const next = { ...r, ...pendingUpdate };
          table.set(r.id, next);
          updated.push(next);
        }
        return { data: updated[0] ?? null, error: null };
      }

      if (countHead) {
        return { data: null, error: null, count: matched.length };
      }
      return { data: matched[0] ?? null, error: null };
    };

    const builder = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) countHead = true;
        return builder;
      },
      insert(row: StoredRow) {
        pendingInsert = row;
        return builder;
      },
      update(patch: Record<string, unknown>) {
        pendingUpdate = patch;
        return builder;
      },
      upsert(row: Record<string, unknown>) {
        const key = String(row.lesson_id ?? row.id ?? "row");
        getTable(tableName).set(key, { id: key, ...row });
        return Promise.resolve({ data: row, error: null });
      },
      delete() {
        const table = getTable(tableName);
        return {
          eq(col: string, val: unknown) {
            filters.push((r) => r[col] === val);
            return this;
          },
          then(resolve: (v: { error: null }) => void) {
            for (const [k, r] of table.entries()) {
              if (filters.every((fn) => fn(r))) table.delete(k);
            }
            resolve({ error: null });
          },
        };
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      single: execute,
      maybeSingle: execute,
      then(resolve: (v: { data: StoredRow | StoredRow[] | null; error: null; count?: number }) => void) {
        void execute().then(resolve);
      },
    };
    return builder;
  };

  const client = {
    from: (table: string) => makeQuery(table),
    rpc: async (_fn: string, params: { p_owner: string; p_lessons?: number }) => {
      const usage = getTable("usage_counters");
      const existing = usage.get(params.p_owner) ?? { id: params.p_owner, lessons: 0 };
      const nextLessons = Number(existing.lessons ?? 0) + (params.p_lessons ?? 0);
      const next = { ...existing, lessons: nextLessons };
      usage.set(params.p_owner, next);
      return { data: next, error: null };
    },
    storage: {
      from: () => ({
        upload: async () => ({ error: null }),
        download: async () => ({ data: new Blob([]), error: null }),
        list: async () => ({ data: [], error: null }),
        remove: async () => ({ error: null }),
      }),
    },
  };

  return client as unknown as SupabaseClient;
}

describe("Lessons & Demo routes", () => {
  it("creates, streams, replays, and isolates lessons by owner (404 cross-user)", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-kid";
    jwk.alg = "RS256";
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const signOwner = async (sub: string) =>
      new SignJWT({ role: "authenticated", is_anonymous: true })
        .setProtectedHeader({ alg: "RS256", kid: "test-kid" })
        .setSubject(sub)
        .setIssuer("https://example.supabase.co/auth/v1")
        .setAudience("authenticated")
        .setExpirationTime("1h")
        .sign(privateKey);

    const ownerA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const ownerB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const tokenA = await signOwner(ownerA);
    const tokenB = await signOwner(ownerB);

    const env = loadEnv({
      NODE_ENV: "test",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      GEMINI_API_KEY: "test-key",
      LLM_STRONG_CHAIN: "gemini:test-strong",
      LLM_FAST_CHAIN: "gemini:test-fast",
    });

    const fakeProvider: ChatProvider = {
      name: "gemini",
      vision: true,
      async complete(): Promise<{ text: string; usage: Usage }> {
        return {
          text: JSON.stringify({
            core_objective: "Understand linear slope",
            board_summary: "Slide 1 defines y = mx + b.",
            worked_solution: {
              steps: [{ n: 1, explanation: "Identify slope m", result: "m = 2" }],
              final_answer: "m = 2",
              verification: { method: "independent_resolve", passed: true, notes: "verified" },
            },
            likely_misconceptions: [],
            exam_traps: [],
            source_pages_used: [],
          }),
          usage: { inputTokens: 10, outputTokens: 10 },
        };
      },
      async *stream(): AsyncIterable<string> {
        yield '{"t":"slide","id":"s1","title":"Slope Intercept","source_pages":[]}\n';
        yield '{"t":"step","slide_id":"s1","id":"s1_t1","speech_text":"Slope m measures steepness.","canvas_actions":[{"id":"a1","type":"write_text","text":"y = mx + b","style":"heading"}]}\n';
      },
    };

    const fakeDb = createFakeSupabase();
    const app = await buildApp({
      env,
      keyResolver: jwks,
      supabase: { admin: fakeDb, userClient: () => fakeDb },
      aiRouter: createAiRouter({
        env,
        logger: createLogger({ ...env, LOG_LEVEL: "silent" }),
        providers: { gemini: fakeProvider },
      }),
    });

    // 1. POST /v1/lessons
    const createRes = await app.inject({
      method: "POST",
      url: "/v1/lessons",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { mode: "topic_explainer", language: "en", prompt: "Explain y = mx + b" },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as { lesson_id: string; status: string };
    expect(created.status).toBe("queued");

    // 2. Cross-user GET returns 404 (not 403)
    const crossGet = await app.inject({
      method: "GET",
      url: `/v1/lessons/${created.lesson_id}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(crossGet.statusCode).toBe(404);

    // 3. GET /v1/lessons/:id/stream generates & streams SSE events
    const streamRes = await app.inject({
      method: "GET",
      url: `/v1/lessons/${created.lesson_id}/stream`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(streamRes.statusCode).toBe(200);
    expect(streamRes.body).toContain("event: lesson.meta");
    expect(streamRes.body).toContain("event: slide");
    expect(streamRes.body).toContain("event: step");
    expect(streamRes.body).toContain("event: lesson.done");

    // 4. GET /v1/lessons/:id returns ready PublicLessonProtocol without teacher_notes
    const detailRes = await app.inject({
      method: "GET",
      url: `/v1/lessons/${created.lesson_id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detailBody = detailRes.json() as Record<string, unknown>;
    expect(detailBody.status).toBe("ready");
    expect("teacher_notes" in detailBody).toBe(false);

    // 5. POST /v1/demo/socratic_helper creates ready golden fixture lesson
    const demoRes = await app.inject({
      method: "POST",
      url: "/v1/demo/socratic_helper",
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(demoRes.statusCode).toBe(201);
    expect((demoRes.json() as { status: string }).status).toBe("ready");

    await app.close();
  });

  it("emits singular error.capacity when quota RPC fails in production/test, and falls back to fixture in dev", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-kid";
    jwk.alg = "RS256";
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const signOwner = async (sub: string) =>
      new SignJWT({ role: "authenticated", is_anonymous: true })
        .setProtectedHeader({ alg: "RS256", kid: "test-kid" })
        .setSubject(sub)
        .setIssuer("https://example.supabase.co/auth/v1")
        .setAudience("authenticated")
        .setExpirationTime("1h")
        .sign(privateKey);

    const owner = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const token = await signOwner(owner);

    const makeBrokenQuotaDb = (): SupabaseClient => {
      const base = createFakeSupabase();
      return {
        ...(base as unknown as Record<string, unknown>),
        rpc: async () => ({ data: null, error: { code: "PGRST", message: "Invalid API key" } }),
      } as unknown as SupabaseClient;
    };

    // 1. In test/prod: fail closed with error.capacity (singular)
    const testEnv = loadEnv({
      NODE_ENV: "test",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      GEMINI_API_KEY: "test-key",
      LLM_STRONG_CHAIN: "gemini:test-strong",
      LLM_FAST_CHAIN: "gemini:test-fast",
    });
    const prodApp = await buildApp({
      env: testEnv,
      keyResolver: jwks,
      supabase: { admin: makeBrokenQuotaDb(), userClient: () => makeBrokenQuotaDb() },
    });
    const failRes = await prodApp.inject({
      method: "POST",
      url: "/v1/lessons",
      headers: { authorization: `Bearer ${token}` },
      payload: { mode: "topic_explainer", language: "en", prompt: "1/2 + 1/4 = ?" },
    });
    expect(failRes.statusCode).toBe(503);
    expect(failRes.json()).toMatchObject({
      error: { code: "capacity", message_key: "error.capacity", retryable: true },
    });
    await prodApp.close();

    // 2. In development with DEMO_FIXTURE_FALLBACK=true: gracefully fall back to golden fixture
    const devEnv = loadEnv({
      NODE_ENV: "development",
      LOG_LEVEL: "silent",
      DEMO_FIXTURE_FALLBACK: "true",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
    });
    const devDb = makeBrokenQuotaDb();
    const devApp = await buildApp({
      env: devEnv,
      keyResolver: jwks,
      supabase: { admin: devDb, userClient: () => devDb },
    });
    const okRes = await devApp.inject({
      method: "POST",
      url: "/v1/lessons",
      headers: { authorization: `Bearer ${token}` },
      payload: { mode: "topic_explainer", language: "en", prompt: "1/2 + 1/4 = ?" },
    });
    expect(okRes.statusCode).toBe(201);
    const created = okRes.json() as { lesson_id: string; status: string };
    expect(created.status).toBe("ready");

    const detailRes = await devApp.inject({
      method: "GET",
      url: `/v1/lessons/${created.lesson_id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect((detailRes.json() as { fixture: boolean }).fixture).toBe(true);
    await devApp.close();
  });

  it("isolates planner fingerprints between PDF and text prompts and accepts Postgres +00:00 timestamps", () => {
    const pdfFp = computePlannerFingerprint({
      sourceKind: "pdf",
      mode: "topic_explainer",
      language: "en",
      pdfSha256: "a".repeat(64),
      userPrompt: null,
    });
    const textFp = computePlannerFingerprint({
      sourceKind: "prompt",
      mode: "topic_explainer",
      language: "en",
      pdfSha256: null,
      userPrompt: "Explain photosynthesis in 3 steps",
    });
    const textExamFp = computePlannerFingerprint({
      sourceKind: "prompt",
      mode: "exam_prep",
      language: "en",
      pdfSha256: null,
      userPrompt: "Explain photosynthesis in 3 steps",
    });
    expect(pdfFp).not.toBe(textFp);
    expect(textFp).not.toBe(textExamFp);

    const parsed = LessonDetailResponseSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      status: "ready",
      mode: "topic_explainer",
      language: "en",
      title: "Explain photosynthesis",
      illustrations: false,
      fixture: false,
      source_lesson_id: null,
      notebook_id: null,
      kept_at: "2026-12-12T12:34:56.789+00:00",
      created_at: "2026-12-12T12:34:56.789+00:00",
      progress: { slide_index: 0, step_index: 0 },
      protocol: null,
    });
    expect(parsed.success).toBe(true);
  });
});
