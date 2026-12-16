// ---- Path: apps/web/src/app/(app)/new/page.tsx ----
import type { Metadata } from "next";
import { WorkspaceHome } from "@/components/composer/WorkspaceHome";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: `${t("new.title")} · ${t("brand.name")}`,
};

export default function NewLessonPage() {
  return <WorkspaceHome />;
}
