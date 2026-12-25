// ---- Path: apps/api/test/public-demo-auth.test.ts ----
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadEnv } from "../src/config/env";
import { generateKeyPair, createLocalJWKSet, exportJWK } from "jose";

async function makeTestApp() {
  const { publicKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-kid";
  jwk.alg = "ES256";
  const keyResolver = createLocalJWKSet({ keys: [jwk] });
  const env = loadEnv({
    NODE_ENV: "test",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "test-anon",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
    WEB_ORIGIN: "http://localhost:3000",
  });
  return buildApp({ env, keyResolver });
}

describe("public demo access vs strict authenticated user routes", () => {
  it("allows unauthenticated POST /v1/demo/:slug as a stateless fixture reference", async () => {
    const app = await makeTestApp();
    try {
      const res = await app.inject({
        method: "POST",
        url: "/v1/demo/fractions-adding?language=en",
      });
      expect(res.statusCode).toBe(201);
      const body = res.json() as { lesson_id: string; status: string };
      expect(body.lesson_id).toBe("fractions-adding");
      expect(body.status).toBe("ready");
    } finally {
      await app.close();
    }
  });

  it("rejects unauthenticated POST /v1/qa for UUID user-owned lessons with 401", async () => {
    const app = await makeTestApp();
    try {
      const res = await app.inject({
        method: "POST",
        url: "/v1/qa",
        payload: {
          request_id: randomUUID(),
          lesson_id: randomUUID(),
          pointer: { slide_index: 0, step_index: 0 },
          language: "en",
          context: "raise_hand",
          kind: "text",
          question_text: "What does this mean?",
        },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it("allows unauthenticated POST /v1/qa for built-in demo slugs without 401", async () => {
    const app = await makeTestApp();
    try {
      const res = await app.inject({
        method: "POST",
        url: "/v1/qa",
        payload: {
          request_id: randomUUID(),
          lesson_id: "fractions-adding",
          pointer: { slide_index: 0, step_index: 0 },
          language: "en",
          context: "raise_hand",
          kind: "text",
          question_text: "Why do we need a common denominator?",
        },
      });
      expect(res.statusCode).toBe(200);
      expect(String(res.headers["content-type"])).toContain("text/event-stream");
      expect(res.body).toContain("qa.accepted");
      expect(res.body).toContain("qa.step");
      expect(res.body).toContain("qa.done");
    } finally {
      await app.close();
    }
  });

  it("keeps user-owned lesson creation strictly 401 without auth", async () => {
    const app = await makeTestApp();
    try {
      const res = await app.inject({
        method: "POST",
        url: "/v1/lessons",
        payload: { mode: "topic_explainer", language: "en", prompt: "Explain mitosis" },
      });
      expect(res.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
