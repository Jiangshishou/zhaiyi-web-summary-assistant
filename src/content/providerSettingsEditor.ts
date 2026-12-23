import {
  createDeepSeekWebProviderSettings,
  DEEPSEEK_WEB_PROVIDER_ID,
  DEEPSEEK_WEB_PROVIDER_LABEL,
  isExcludedCustomPanelProviderId
} from "../shared/providerPolicy";
import type { ModelInfo, ProviderConfig, ProviderId, ProviderSettings, Settings } from "../shared/types";

const ownProvider = (providers: ProviderSettings | undefined, id: ProviderId): ProviderConfig | undefined =>
  providers && Object.hasOwn(providers, id) ? providers[id] : undefined;

export function providerLabel(providerId: ProviderId, providers?: ProviderSettings): string {
  return ownProvider(providers, providerId)?.name || (providerId === DEEPSEEK_WEB_PROVIDER_ID ? DEEPSEEK_WEB_PROVIDER_LABEL : providerId);
}

export function createDeepSeekWebProviderConfig(selectedModel: string, dynamicModels?: ModelInfo[]): ProviderConfig {
  return createDeepSeekWebProviderSettings(selectedModel, dynamicModels);
}

export function sanitizePanelProviders(providers: ProviderSettings): ProviderSettings {
  const next: ProviderSettings = {};
  for (const [id, config] of Object.entries(providers)) if (!isExcludedCustomPanelProviderId(id)) next[id] = config;
  return next;
}

export interface ProviderDraftEditHost {
  getProviders: () => ProviderSettings | undefined;
  setProviders: (next: ProviderSettings) => void;
  readPanelProviders: (fallback: ProviderSettings) => ProviderSettings;
  savePanelSettings: (options?: { feedback?: boolean; render?: boolean }) => void;
}

export class ProviderDraftEdit {
  constructor(private readonly host: ProviderDraftEditHost) {}
  commit(providerId: ProviderId, change: (draft: ProviderSettings) => ProviderSettings, flushDraftToDom: () => void): boolean {
    const providers = this.host.getProviders();
    if (!ownProvider(providers, providerId)) return false;
    this.host.setProviders(change(this.host.readPanelProviders(sanitizePanelProviders(providers!))));
    flushDraftToDom();
    this.host.savePanelSettings({ feedback: false, render: false });
    return true;
  }
}

export function addCustomProviderDraft(providers: ProviderSettings): { providerId: ProviderId; providers: ProviderSettings } {
  let index = Object.keys(providers).length + 1;
  while (Object.hasOwn(providers, `custom_${index}`)) index++;
  const providerId = `custom_${index}`;
  return { providerId, providers: { ...providers, [providerId]: { name: "服务商", apiKey: "", baseUrl: "", selectedModel: "", models: [{ id: "", label: "", enabled: true }] } } };
}

export function addProviderModelDraft(providers: ProviderSettings, providerId: ProviderId): ProviderSettings {
  const provider = ownProvider(providers, providerId);
  return provider ? { ...providers, [providerId]: { ...provider, models: [...provider.models, { id: "", label: "", enabled: true }] } } : providers;
}

export function deleteProviderModelDraft(providers: ProviderSettings, providerId: ProviderId, index: number): ProviderSettings {
  const provider = ownProvider(providers, providerId);
  return provider && Number.isInteger(index) ? { ...providers, [providerId]: { ...provider, models: provider.models.filter((_, i) => i !== index) } } : providers;
}

export function addFetchedProviderModelDraft(
  providers: ProviderSettings, providerId: ProviderId, modelId: string, candidates?: { providerId: string; models: ModelInfo[] }
): ProviderSettings {
  const provider = ownProvider(providers, providerId);
  if (!provider) return providers;
  const cand = candidates?.providerId === providerId ? candidates.models.find((m) => m.id === modelId) : undefined;
  const fetched: ModelInfo = { id: modelId, label: cand?.label || modelId, enabled: true, ...(cand?.thinkingLevels ? { thinkingLevels: cand.thinkingLevels } : {}) };
  const blankIdx = provider.models.findIndex((m) => m.id.trim() === "");
  const models = blankIdx >= 0 ? provider.models.map((m, i) => (i === blankIdx ? fetched : m)) : [...provider.models, fetched];
  return { ...providers, [providerId]: { ...provider, selectedModel: provider.selectedModel || modelId, models } };
}

export function settingsWithValidDefaultProvider(settings: Settings, providers: ProviderSettings): Settings {
  return { ...settings, defaultProvider: ownProvider(providers, settings.defaultProvider) ? settings.defaultProvider : Object.keys(providers)[0] ?? "" };
}

export function isProviderId(value: string): value is ProviderId { return Boolean(value) && value !== "__add_custom_provider__"; }

export function panelVisibleModels(config: ProviderConfig): ModelInfo[] {
  return config.models.filter((m) => { const id = m.id.trim(); return !id || id === config.selectedModel || m.enabled !== false; });
}

export function providerModelListHeight(modelCount: number): number {
  const rows = Math.min(Math.max(modelCount, 0), 5);
  return rows === 0 ? 0 : rows * 38 + (rows - 1) * 8;
}
