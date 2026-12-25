// ---- Path: apps/web/src/app/(app)/lesson/[lessonId]/page.tsx ----
import { notFound } from "next/navigation";
import { resolveLessonPageId } from "@/lib/routes/lesson-route";
import { LessonClient } from "./LessonClient";

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams?: Promise<{ lang?: string; sample?: string }>;
}) {
  const { lessonId } = await params;
  const resolved = resolveLessonPageId(lessonId);
  if (!resolved) notFound();

  const qs = searchParams ? await searchParams : {};
  const demoLang = qs.lang === "bn" ? "bn" : qs.lang === "en" ? "en" : undefined;
  return <LessonClient lessonId={resolved.id} demoLang={demoLang} demoSample={qs.sample} />;
}
