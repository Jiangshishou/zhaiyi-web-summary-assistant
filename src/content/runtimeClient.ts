import { sendRuntimeMessage } from "./sendMessage";
import type { RuntimeRequest } from "../shared/messages";
import type { PanelState, ProviderId, ProviderSettings, Settings, SourcePayload, SubtitleSegment, SubtitleTranslationTarget, SummaryCachePolicy } from "../shared/types";

export const getPanelBootstrap = (url: string, domain: string) => sendRuntimeMessage({ type: "YM_GET_PANEL_BOOTSTRAP", url, domain });
export const getSettings = () => sendRuntimeMessage({ type: "YM_GET_SETTINGS" });
export const saveSettings = (settings: Settings) => sendRuntimeMessage({ type: "YM_SAVE_SETTINGS", settings });
export const probeDeepSeekWeb = () => sendRuntimeMessage({ type: "YM_PROBE_DEEPSEEK_WEB" });
export const getProviders = () => sendRuntimeMessage({ type: "YM_GET_PROVIDERS" });
export const saveProviders = (providers: ProviderSettings) => sendRuntimeMessage({ type: "YM_SAVE_PROVIDERS", providers });
export const listProviderModels = (providerId: ProviderId) => sendRuntimeMessage({ type: "YM_LIST_MODELS", providerId });
export const getPageCache = (url: string) => sendRuntimeMessage({ type: "YM_GET_PAGE_CACHE", url });
export const clearPageCache = (url: string) => sendRuntimeMessage({ type: "YM_CLEAR_PAGE_CACHE", url });
export const clearPageCaches = () => sendRuntimeMessage({ type: "YM_CLEAR_PAGE_CACHES" });
export const getCommandShortcuts = () => sendRuntimeMessage({ type: "YM_GET_COMMAND_SHORTCUTS" });
export const getPanelState = (domain: string) => sendRuntimeMessage({ type: "YM_GET_PANEL_STATE", domain });
export const savePanelState = (domain: string, state: PanelState) => sendRuntimeMessage({ type: "YM_SAVE_PANEL_STATE", domain, state });
export const fetchSourceBinary = (url: string) => sendRuntimeMessage({ type: "YM_FETCH_SOURCE_BINARY", url });
export const openExtensionShortcuts = () => sendRuntimeMessage({ type: "YM_OPEN_EXTENSION_SHORTCUTS" });
export const translateSubtitles = (sourceTitle: string, segments: SubtitleSegment[], targetLanguage: SubtitleTranslationTarget) =>
  sendRuntimeMessage({ type: "YM_TRANSLATE_SUBTITLES", sourceTitle, segments, targetLanguage });

export function generateSummary(source: SourcePayload, requestId?: string, traceId?: string, cachePolicy?: SummaryCachePolicy) {
  let payloadSource = source, sourceMarkdownSameAsText: boolean | undefined;
  if (source.sourceText !== undefined || (source.sourceMarkdown !== undefined && source.sourceMarkdown === source.text)) {
    const copy: SourcePayload = { ...source };
    if (copy.sourceMarkdown !== undefined && copy.sourceMarkdown === copy.text) { delete copy.sourceMarkdown; sourceMarkdownSameAsText = true; }
    delete copy.sourceText;
    payloadSource = copy;
  }
  const req: Extract<RuntimeRequest, { type: "YM_GENERATE_SUMMARY" }> = {
    type: "YM_GENERATE_SUMMARY", source: payloadSource,
    ...(requestId ? { requestId } : {}), ...(traceId ? { traceId } : {}),
    ...(cachePolicy ? { cachePolicy } : {}), ...(sourceMarkdownSameAsText ? { sourceMarkdownSameAsText } : {})
  };
  return sendRuntimeMessage(req);
}
