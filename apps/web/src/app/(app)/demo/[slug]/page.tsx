// ---- Path: apps/web/src/app/(app)/demo/[slug]/page.tsx ----
import { notFound } from "next/navigation";
import { LessonClient } from "@/app/(app)/lesson/[lessonId]/LessonClient";
import { resolveDemoRouteSlug, resolveLessonPageId } from "@/lib/routes/lesson-route";

export default async function DemoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ lang?: string; sample?: string }>;
}) {
  const { slug } = await params;
  const demoSlug = resolveDemoRouteSlug(slug);
  const resolved = demoSlug ? { id: demoSlug } : resolveLessonPageId(slug);
  if (!resolved) notFound();

  const qs = searchParams ? await searchParams : {};
  const demoLang = qs.lang === "bn" ? "bn" : qs.lang === "en" ? "en" : undefined;
  return <LessonClient lessonId={resolved.id} demoLang={demoLang} demoSample={qs.sample} />;
}
