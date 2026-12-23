import type { SourceExtractionDiagnostics, SourceExtractionStage, SourceKind } from "./types";

const STATUS_LABELS: Record<SourceExtractionStage["status"], string> = {
  success: "成功", warning: "注意", failed: "失败", skipped: "跳过"
};

export const sourceDiagnosticsNeedAttention = (diagnostics: SourceExtractionDiagnostics | undefined, sourceKind?: SourceKind): boolean =>
  !diagnostics ? sourceKind === "fallback" : Boolean(diagnostics.lowConfidence || sourceKind === "fallback" || diagnostics.stages.some((s) => s.status === "warning" || s.status === "failed"));

export const diagnosticStatusLabel = (status: SourceExtractionStage["status"]): string => STATUS_LABELS[status];
