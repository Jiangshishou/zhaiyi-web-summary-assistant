import type { ModelInfo, ModelThinkingLevel, ProviderId, ProviderSettings } from "./types";

export const DEEPSEEK_WEB_PROVIDER_ID: ProviderId = "deepseek-web";
export const DEEPSEEK_WEB_PROVIDER_LABEL = "DeepSeek 网页端";
export const DEEPSEEK_WEB_MODELS: ModelInfo[] = [{ id: "deepseek-chat", label: "DeepSeek" }];

export const FORBIDDEN_PROVIDER_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const LEGACY_RETIRED_PROVIDER_IDS = new Set(["openai", "claude", "gemini", "gemini-web", "qwen-web", "ima-web"]);

const THINKING_LEVELS = new Set<ModelThinkingLevel>(["disabled", "enabled", "standard", "deep", "extended", "high", "max"]);
const DISABLED_DEFAULT_THINKING_MODELS = new Set(["mimo-v2.5", "mimo-v2.5-pro", "deepseek-v4-flash", "deepseek-v4-pro"]);

export interface ResolvedCompletionThinking {
  thinking?: { type: "enabled" | "disabled" };
  reasoningEffort?: "high" | "max";
}

/** Builds normalized DeepSeek Web provider settings from dynamic or default model catalogs. */
export function createDeepSeekWebProviderSettings(selectedModel?: string, dynamicModels?: ModelInfo[]): ProviderSettings[ProviderId] {
  const models = dynamicModels?.length ? dynamicModels : DEEPSEEK_WEB_MODELS;
  const trimmed = selectedModel?.trim() ?? "";
  const resolved = models.some((m) => m.id === trimmed) ? trimmed : (models[0]?.id ?? "");
  return { name: DEEPSEEK_WEB_PROVIDER_LABEL, apiKey: "", baseUrl: "", selectedModel: resolved, models: models.map((m) => ({ ...m, enabled: true })) };
}

/** Returns true for prototype-pollution keys or retired built-in provider IDs; keeps deepseek-web valid. */
export function isLegacyOrForbiddenProviderId(id: string): boolean {
  return FORBIDDEN_PROVIDER_KEYS.has(id) || LEGACY_RETIRED_PROVIDER_IDS.has(id);
}

/** Returns true for provider IDs hidden from the custom-provider editor (built-in web, retired, or forbidden). */
export function isExcludedCustomPanelProviderId(id: string): boolean {
  return id === DEEPSEEK_WEB_PROVIDER_ID || isLegacyOrForbiddenProviderId(id);
}

/** Migrates retired defaultProvider IDs (gemini-web -> deepseek-web; other retired built-ins -> empty). */
export function migrateLegacyDefaultProvider(providerId: string): { next: ProviderId; changed: boolean } {
  if (providerId === "gemini-web") return { next: DEEPSEEK_WEB_PROVIDER_ID, changed: true };
  if (LEGACY_RETIRED_PROVIDER_IDS.has(providerId)) return { next: "", changed: true };
  return { next: providerId, changed: false };
}

/** Filters an arbitrary value down to recognized ModelThinkingLevel entries. */
export function readModelThinkingLevels(value: unknown): ModelThinkingLevel[] {
  return Array.isArray(value) ? value.filter((v): v is ModelThinkingLevel => typeof v === "string" && THINKING_LEVELS.has(v as ModelThinkingLevel)) : [];
}

/** Returns true when a built-in/known thinking model defaults to disabled thinking for TTFT. */
export function isDisabledDefaultThinkingModel(modelId: string): boolean {
  return DISABLED_DEFAULT_THINKING_MODELS.has(modelId.toLowerCase());
}

/** Resolves available UI thinking levels for a provider/model pair. */
export function resolveModelThinkingLevels(providerId: ProviderId, modelId: string, declaredLevels?: ModelThinkingLevel[]): ModelThinkingLevel[] {
  if (providerId === DEEPSEEK_WEB_PROVIDER_ID) return ["disabled", "enabled"];
  if (declaredLevels?.length) return declaredLevels;
  const id = modelId.toLowerCase();
  if (id === "mimo-v2.5" || id === "mimo-v2.5-pro") return ["disabled", "enabled"];
  if (id === "deepseek-v4-flash" || id === "deepseek-v4-pro") return ["disabled", "high", "max"];
  return [];
}

/** Resolves the provider request thinking payload for a provider, model, and saved level. */
export function resolveProviderThinkingPayload(providerId: ProviderId, modelId: string, saved?: ModelThinkingLevel): ResolvedCompletionThinking | undefined {
  const m = modelId.toLowerCase();
  if (providerId === DEEPSEEK_WEB_PROVIDER_ID || m === "mimo-v2.5" || m === "mimo-v2.5-pro") {
    return { thinking: { type: saved === "enabled" ? "enabled" : "disabled" } };
  }
  if (m === "deepseek-v4-flash" || m === "deepseek-v4-pro") {
    if (saved === "high" || saved === "max") return { thinking: { type: "enabled" }, reasoningEffort: saved };
    if (saved === "enabled") return { thinking: { type: "enabled" }, reasoningEffort: "high" };
    return { thinking: { type: "disabled" } };
  }
  return undefined;
}
