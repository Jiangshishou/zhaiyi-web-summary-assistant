import { resolveProviderThinkingPayload } from "../shared/providerPolicy";
import type { CompletionThinking } from "./summarizer";
import type { ModelThinkingLevel, ProviderConfig, ProviderId, Settings } from "../shared/types";

export interface ProviderTraits { readonly skipsChunking: boolean; readonly nativeWebSearch: boolean; }
export const BUILT_IN_PROVIDER_TRAITS = {
  "deepseek-web": { skipsChunking: true, nativeWebSearch: true }
} as const satisfies Record<string, ProviderTraits>;
export type BuiltInProviderId = keyof typeof BUILT_IN_PROVIDER_TRAITS;

const DEFAULT_TRAITS: ProviderTraits = { skipsChunking: false, nativeWebSearch: false };
const TRAITS_MAP = new Map<ProviderId, ProviderTraits>(Object.entries(BUILT_IN_PROVIDER_TRAITS));

export const resolveProviderTraits = (providerId: ProviderId): ProviderTraits => TRAITS_MAP.get(providerId) ?? DEFAULT_TRAITS;

export interface ProviderCapabilities extends ProviderTraits {
  thinking?: CompletionThinking;
  streaming: boolean;
  modelThinkingLevels?: ModelThinkingLevel[];
}

export function resolveProviderCapabilities(providerId: ProviderId, config: ProviderConfig, settings: Settings): ProviderCapabilities {
  const selectedModel = config.models.find((m) => m.id === config.selectedModel);
  return {
    ...resolveProviderTraits(providerId),
    thinking: resolveProviderThinkingPayload(providerId, config.selectedModel, settings.modelThinkingLevels?.[`${providerId}:${config.selectedModel}`]),
    streaming: true,
    ...(selectedModel?.thinkingLevels?.length ? { modelThinkingLevels: selectedModel.thinkingLevels } : {})
  };
}
