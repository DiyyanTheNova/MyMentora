// ---- Path: apps/web/src/components/whiteboard/ActionRenderer.tsx ----
import type { AnnotateTargetAction, CanvasAction } from "@tutor/shared";
import { TextSlot } from "./slots/TextSlot";
import { LatexSlot } from "./slots/LatexSlot";
import { PlotSlot } from "./slots/PlotSlot";
import { VectorDiagramSlot } from "./slots/VectorDiagramSlot";
import { TimelineSlot } from "./slots/TimelineSlot";
import { FlowchartSlot } from "./slots/FlowchartSlot";
import { FractionModelSlot } from "./slots/FractionModelSlot";
import { GeometrySlot } from "./slots/GeometrySlot";
import { CitationRow } from "./slots/CitationChip";
import { CheckForUnderstanding } from "./slots/CheckForUnderstanding";
import { DiagnosticQuiz } from "./slots/DiagnosticQuiz";

export type ActionRendererProps = {
  action: CanvasAction;
  width: number;
  annotations?: readonly AnnotateTargetAction[];
  onOpenPage?: ((page: number) => void) | undefined;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
};

/** Exhaustive switch: adding a 13th action type to @tutor/shared fails compilation here until it is drawn. */
export function ActionRenderer({ action, width, annotations = [], onOpenPage, onAnswer }: ActionRendererProps) {
  const part = annotations.find((a) => a.target_part !== undefined)?.target_part;
  switch (action.type) {
    case "write_text":
      return <TextSlot action={action} />;
    case "render_latex":
      return <LatexSlot action={action} />;
    case "plot_function":
      return <PlotSlot action={action} width={width} />;
    case "draw_vector_diagram":
      return <VectorDiagramSlot action={action} width={width} {...(part !== undefined ? { highlightPart: part } : {})} />;
    case "draw_timeline":
      return <TimelineSlot action={action} width={width} {...(part !== undefined ? { highlightPart: part } : {})} />;
    case "draw_flowchart":
      return <FlowchartSlot action={action} width={width} {...(part !== undefined ? { highlightPart: part } : {})} />;
    case "draw_fraction_model":
      return <FractionModelSlot action={action} width={width} {...(part !== undefined ? { highlightPart: part } : {})} />;
    case "draw_geometry":
      return <GeometrySlot action={action} width={width} {...(part !== undefined ? { highlightPart: part } : {})} />;
    case "annotate_target":
      return null; // drawn by AnnotationLayer over its target
    case "source_citation":
      return <CitationRow actions={[action]} onOpenPage={onOpenPage} />;
    case "check_for_understanding":
      return <CheckForUnderstanding action={action} onAnswer={onAnswer} />;
    case "diagnostic_quiz":
      return <DiagnosticQuiz action={action} onOpenPage={onOpenPage} />;
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}
