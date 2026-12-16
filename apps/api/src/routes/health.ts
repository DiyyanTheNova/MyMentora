// ---- Path: /apps/api/src/routes/health.ts ----
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { routeLimit } from "../plugins/rate-limit";

const Query = z.object({ deep: z.enum(["0", "1", "true", "false"]).optional() });
const Reply = z.object({ ok: z.boolean(), db: z.enum(["ok", "down"]).optional() });

/** GET /health → {ok:true}. `?deep=1` adds a ≤3 s Supabase ping (also used by the 5-day GitHub Actions keep-alive). */
export const healthRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/health",
    { schema: { querystring: Query, response: { 200: Reply, 503: Reply } }, config: routeLimit(60) },
    async (req, reply) => {
      if (req.query.deep !== "1" && req.query.deep !== "true") return { ok: true };

      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 3_000);
      let db: "ok" | "down" = "down";
      try {
        const { error } = await app.supabaseAdmin.from("profiles").select("id").limit(1).abortSignal(ac.signal);
        db = error ? "down" : "ok";
      } catch {
        db = "down";
      } finally {
        clearTimeout(timer);
      }
      if (db === "down") return reply.code(503).send({ ok: false, db });
      return { ok: true, db };
    },
  );
};
