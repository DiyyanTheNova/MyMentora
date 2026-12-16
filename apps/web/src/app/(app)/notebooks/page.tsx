// ---- Path: apps/web/src/app/(app)/notebooks/page.tsx ----
import type { Metadata } from "next";
import { NotebookShelf } from "@/components/notebooks/NotebookShelf";
import { t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: `Your Notebooks · ${t("brand.name")}`,
};

export default function NotebooksPage() {
  return <NotebookShelf />;
}
