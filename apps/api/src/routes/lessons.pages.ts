// ---- Path: /apps/api/src/routes/lessons.pages.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { LIMITS, UuidSchema } from "@tutor/shared";
import { AppError } from "../lib/errors";
import { routeLimit } from "../plugins/rate-limit";
import { getOrRenderPagePng } from "../services/ingest/page-render";

const Params = z.object({
  lessonId: UuidSchema,
  page: z.coerce.number().int().min(1).max(LIMITS.PDF_MAX_PAGES_USER),
});

const LessonRow = z.object({
  id: z.string().uuid(),
  owner_id: z.string().uuid(),
  source_lesson_id: z.string().uuid().nullable(),
  source_kind: z.enum(["pdf", "prompt"]),
  pdf_storage_path: z.string().nullable(),
  pdf_page_count: z.number().int().nullable(),
});
type LessonRowT = z.infer<typeof LessonRow>;
const COLS = "id,owner_id,source_lesson_id,source_kind,pdf_storage_path,pdf_page_count";

/** RLS-scoped read; plus an explicit owner check (belt and braces). Any miss is a 404 — never 403 — so ids can't be probed. */
async function fetchOwned(client: SupabaseClient, ownerId: string, id: string): Promise<LessonRowT> {
  const { data, error } = await client.from("lessons").select(COLS).eq("id", id).maybeSingle();
  if (error) throw new AppError("capacity", { message: "Could not load the lesson." });
  const row = LessonRow.safeParse(data);
  if (!row.success || row.data.owner_id !== ownerId) throw new AppError("not_found");
  return row.data;
}

/** GET /v1/lessons/:lessonId/pages/:page → image/png (S-07: the raw PDF never reaches the browser). */
export const lessonPagesRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/v1/lessons/:lessonId/pages/:page",
    { schema: { params: Params }, config: routeLimit(60, { byOwner: true }) },
    async (req, reply) => {
      const owner = req.owner;
      if (!owner) throw new AppError("unauthorized");
      const client = app.userClient(owner.jwt);

      const lesson = await fetchOwned(client, owner.id, req.params.lessonId);
      const root = lesson.source_lesson_id ? await fetchOwned(client, owner.id, lesson.source_lesson_id) : lesson;

      if (root.source_kind !== "pdf" || !root.pdf_storage_path || root.pdf_page_count === null) throw new AppError("not_found");
      if (req.params.page > root.pdf_page_count) throw new AppError("not_found");

      const png = await getOrRenderPagePng(
        app.supabaseAdmin,
        { rootLessonId: root.id, pdfPath: root.pdf_storage_path, page: req.params.page, pageCount: root.pdf_page_count },
        req.log,
      );
      return reply.header("content-type", "image/png").header("cache-control", "private, max-age=3600").send(png);
    },
  );
};
