// ---- Path: apps/web/src/app/(app)/lesson/[lessonId]/page.tsx ----
import { ModeSchema, UuidSchema } from "@tutor/shared";
import { notFound } from "next/navigation";
import { LessonClient } from "./LessonClient";

export default async function LessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams?: Promise<{ lang?: string; sample?: string }>;
}) {
  const { lessonId } = await params;
  const isUuid = UuidSchema.safeParse(lessonId).success;
  const isDemoMode = ModeSchema.safeParse(lessonId).success;
  if (!isUuid && !isDemoMode) notFound();

  const qs = searchParams ? await searchParams : {};
  const demoLang = qs.lang === "bn" ? "bn" : qs.lang === "en" ? "en" : undefined;
  return <LessonClient lessonId={lessonId} demoLang={demoLang} demoSample={qs.sample} />;
}
