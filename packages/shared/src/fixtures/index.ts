// ---- Path: /packages/shared/src/fixtures/index.ts ----
import type { Mode } from "../schemas/common";
import type { PublicLessonProtocol } from "../schemas/lesson-protocol";
import { GOLDEN_EXAM_PREP } from "./golden-exam-prep";
import { GOLDEN_SOCRATIC_HELPER } from "./golden-socratic-helper";
import { GOLDEN_TOPIC_EXPLAINER } from "./golden-topic-explainer";

export { GOLDEN_EXAM_PREP } from "./golden-exam-prep";
export { GOLDEN_SOCRATIC_HELPER } from "./golden-socratic-helper";
export { GOLDEN_TOPIC_EXPLAINER } from "./golden-topic-explainer";
export { SAMPLE_LESSONS, type SampleQuestion } from "./samples";
export {
  ALL_DEMO_ENTRIES,
  DEMO_CATALOG,
  DEMO_LESSONS,
  DEMO_SLUG_VALUES,
  DemoSlugSchema,
  getDemoLesson,
  resolveDemoSlug,
  type DemoCatalogItem,
  type DemoCategory,
  type DemoLessonEntry,
  type DemoSlug,
} from "./demos/index";

export const GOLDEN_LESSONS: Record<Mode, PublicLessonProtocol> = {
  topic_explainer: GOLDEN_TOPIC_EXPLAINER,
  socratic_helper: GOLDEN_SOCRATIC_HELPER,
  exam_prep: GOLDEN_EXAM_PREP,
};

export function goldenFor(mode: Mode): PublicLessonProtocol {
  return GOLDEN_LESSONS[mode];
}
