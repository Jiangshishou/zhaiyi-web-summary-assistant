import { isDisabledDefaultThinkingModel, resolveModelThinkingLevels } from "../shared/providerPolicy";
import type { ModelThinkingLevel, ProviderId } from "../shared/types";

export interface ThinkingOption { value: ModelThinkingLevel; label: string; }

const LABELS: Record<ModelThinkingLevel, string> = {
  disabled: "直接回答",
  enabled: "先思考",
  standard: "快速思考",
  deep: "深入思考",
  extended: "更深入思考",
  high: "深入思考",
  max: "最深入"
};

export function thinkingOptionsForModel(providerId: ProviderId, modelId: string, thinkingLevels?: ModelThinkingLevel[]): ThinkingOption[] {
  return resolveModelThinkingLevels(providerId, modelId, thinkingLevels).map((value) => ({ value, label: LABELS[value] }));
}

export function defaultThinkingLevelForModel(modelId: string, options: ThinkingOption[]): ModelThinkingLevel {
  if (isDisabledDefaultThinkingModel(modelId) && options.some((o) => o.value === "disabled")) return "disabled";
  return options[0]?.value ?? "standard";
}
