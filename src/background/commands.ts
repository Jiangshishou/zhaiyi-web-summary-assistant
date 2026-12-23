import { refineSourceWithAi } from "./aiContentFilter";
import { fetchSourceBinary } from "./binaryFetch";
import { fetchBilibiliSubtitle } from "./bilibili";
import { probeAndSaveDeepSeekWeb } from "./deepseekWeb";
import { openPanelInTab, isInjectableTabUrl } from "./openPanel";
import { resolveProviderCapabilities } from "./providerCapabilities";
import { resolveProviderAdapter } from "./providers";
import { summarizeSource } from "./summarizer";
import { translateSubtitles } from "./translator";
import { fetchYouTubeSubtitle } from "./youtube";
import { fetchYouTubePageTranscript } from "./youtubePage";
import type { EnsureLiquidGlassResponse, EnsurePageExtractorResponse, RuntimeRequest, RuntimeResponseMap, TabRequest } from "../shared/messages";
import {
  clearPageCache, clearPageCaches, readPageCache, readPanelBootstrap, readPanelState,
  readProviders, readSettings, readSettingsAndProviders, writePageCache, writePanelState,
  writeProviders, writeSettings
} from "../shared/storage";
import type { PageCache, ProviderId, SummaryCachePolicy } from "../shared/types";

const STREAM_CHUNK_BATCH_MS = 32;

export async function getCommandShortcuts(chromeApi: { commands: Pick<typeof chrome.commands, "getAll"> }): Promise<{ shortcuts: Record<string, string> }> {
  const commands = await chromeApi.commands.getAll();
  return { shortcuts: Object.fromEntries(commands.map((c) => [c.name ?? "", c.shortcut ?? ""]).filter(([name]) => name)) };
}

export async function togglePanelFromAction(chromeApi: typeof chrome, tab: chrome.tabs.Tab): Promise<void> {
  const result = await openPanelInTab(chromeApi, tab, { type: "YM_TOGGLE_PANEL" });
  if (!result.ok) {
    console.warn("[YouMind] action: toggle message not delivered", {
      reason: result.reason,
      ...(result.error !== undefined ? { error: result.error instanceof Error ? result.error.message : String(result.error) } : {})
    });
  }
}

export async function handleRuntimeCommand(
  request: RuntimeRequest,
  sender: chrome.runtime.MessageSender,
  chromeApi: typeof chrome = chrome
): Promise<RuntimeResponseMap[RuntimeRequest["type"]]> {
  switch (request.type) {
    case "YM_GET_PANEL_BOOTSTRAP": return readPanelBootstrap(request.url, request.domain);
    case "YM_GET_SETTINGS": return readSettings();
    case "YM_SAVE_SETTINGS": await writeSettings(request.settings); return { ok: true };
    case "YM_PROBE_DEEPSEEK_WEB": return probeAndSaveDeepSeekWeb();
    case "YM_GET_PROVIDERS": return readProviders();
    case "YM_SAVE_PROVIDERS": await writeProviders(request.providers); return { ok: true };
    case "YM_LIST_MODELS": { const { adapter, config } = await resolveActiveProvider(request.providerId); return { models: await adapter.listModels(config) }; }
    case "YM_GET_PAGE_CACHE": return { cache: await readPageCache(request.url) };
    case "YM_GENERATE_SUMMARY":
      return generateSummary(request.source, await resolveTabId(sender, chromeApi), chromeApi, request.requestId, request.traceId, request.cachePolicy, request.sourceMarkdownSameAsText);
    case "YM_CLEAR_PAGE_CACHE": await clearPageCache(request.url); return { ok: true };
    case "YM_CLEAR_PAGE_CACHES": await clearPageCaches(); return { ok: true };
    case "YM_GET_COMMAND_SHORTCUTS": return getCommandShortcuts(chromeApi);
    case "YM_GET_PANEL_STATE": return { state: await readPanelState(request.domain) };
    case "YM_SAVE_PANEL_STATE": await writePanelState(request.domain, request.state); return { ok: true };
    case "YM_FETCH_SOURCE_BINARY": return fetchSourceBinary(request.url);
    case "YM_OPEN_EXTENSION_SHORTCUTS": await chromeApi.tabs.create({ url: "chrome://extensions/shortcuts" }); return { ok: true };
    case "YM_FETCH_BILIBILI_SUBTITLE": return fetchBilibiliSubtitle(request.hints);
    case "YM_FETCH_YOUTUBE_PAGE_TRANSCRIPT": return (await fetchYouTubePageTranscript(chromeApi, await resolveTabId(sender, chromeApi))) ?? {};
    case "YM_FETCH_YOUTUBE_SUBTITLE": return (await fetchYouTubeSubtitle(request.pageUrl)) ?? {};
    case "YM_TRANSLATE_SUBTITLES": {
      const { adapter, config } = await resolveActiveProvider();
      return translateSubtitles(adapter, config, request.sourceTitle, request.segments, request.targetLanguage);
    }
    case "YM_ENSURE_LIQUID_GLASS": return ensureLiquidGlassInTab(sender, chromeApi);
    case "YM_ENSURE_PAGE_EXTRACTOR": return ensurePageExtractorInTab(sender, chromeApi);
  }
}

async function ensureIsolatedAssetInTab(
  sender: chrome.runtime.MessageSender,
  chromeApi: typeof chrome,
  assetFile: string,
  logModule: string
): Promise<EnsureLiquidGlassResponse> {
  const tabId = sender.tab?.id;
  if (typeof tabId !== "number") {
    console.warn(`[YouMind] ${logModule}: missing tab id`, { reason: "missing-tab" });
    return { ok: false, reason: "missing-tab" };
  }
  const tabUrl = sender.tab?.url ?? sender.url ?? "";
  if (!isInjectableTabUrl(tabUrl)) {
    const evidence: { reason: "unsupported-url"; scheme?: string; host?: string } = { reason: "unsupported-url" };
    if (tabUrl) {
      try {
        const parsed = new URL(tabUrl);
        evidence.scheme = parsed.protocol;
        if (parsed.hostname) evidence.host = parsed.hostname;
      } catch { /* invalid url */ }
    }
    console.warn(`[YouMind] ${logModule}: unsupported url`, evidence);
    return { ok: false, reason: "unsupported-url" };
  }
  const hasFrameId = typeof sender.frameId === "number";
  const target: chrome.scripting.InjectionTarget = hasFrameId
    ? { tabId, frameIds: [sender.frameId!] }
    : { tabId };
  try {
    await chromeApi.scripting.executeScript({
      target,
      files: [assetFile],
      world: "ISOLATED"
    });
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (hasFrameId && sender.frameId !== 0) {
      console.warn(`[YouMind] ${logModule}: iframe inject denied`, {
        reason: "inject-failed",
        tabId,
        frameId: sender.frameId,
        error
      });
    } else {
      console.warn(`[YouMind] ${logModule}: inject failed`, {
        reason: "inject-failed",
        tabId,
        error
      });
    }
    return { ok: false, reason: "inject-failed", error };
  }
}

export function ensureLiquidGlassInTab(
  sender: chrome.runtime.MessageSender,
  chromeApi: typeof chrome
): Promise<EnsureLiquidGlassResponse> {
  return ensureIsolatedAssetInTab(sender, chromeApi, "assets/liquid-glass-controls.js", "liquid-controls");
}

export function ensurePageExtractorInTab(
  sender: chrome.runtime.MessageSender,
  chromeApi: typeof chrome
): Promise<EnsurePageExtractorResponse> {
  return ensureIsolatedAssetInTab(sender, chromeApi, "assets/page-extractor.js", "page-extractor");
}

async function resolveTabId(sender: chrome.runtime.MessageSender, chromeApi: typeof chrome): Promise<number | undefined> {
  if (sender.tab?.id !== undefined) return sender.tab.id;
  if (typeof chromeApi.tabs.query !== "function") return undefined;
  try { return (await chromeApi.tabs.query({ active: true, currentWindow: true }))[0]?.id; } catch { return undefined; }
}

async function resolveActiveProvider(providerId?: ProviderId) {
  const { settings, providers } = await readSettingsAndProviders();
  const resolvedId = providerId ?? settings.defaultProvider;
  const config = providers[resolvedId];
  if (!config) throw new Error("还没有选择服务商，请先在设置里添加");
  return { settings, providerId: resolvedId, adapter: resolveProviderAdapter(resolvedId), config };
}

function createBatchedStreamChunkSender(chromeApi: typeof chrome, tabId: number, requestId: string) {
  let buffer = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    if (!buffer) return;
    const chunk = buffer;
    buffer = "";
    chromeApi.tabs.sendMessage(tabId, { type: "YM_STREAM_CHUNK", streamKind: "summary", requestId, chunk } satisfies TabRequest).catch(() => {});
  };
  const onChunk = (chunk: string) => {
    if (!chunk) return;
    buffer += chunk;
    if (chunk.includes("\n")) { flush(); return; }
    if (timer === undefined) timer = setTimeout(flush, STREAM_CHUNK_BATCH_MS);
  };
  return { onChunk, flush };
}

async function generateSummary(
  source: PageCache["source"], tabId: number | undefined, chromeApi: typeof chrome,
  requestId?: string, traceId?: string, cachePolicy: SummaryCachePolicy = "write", sourceMarkdownSameAsText?: boolean
): Promise<RuntimeResponseMap["YM_GENERATE_SUMMARY"]> {
  const { settings, providerId, adapter, config } = await resolveActiveProvider();
  const capabilities = resolveProviderCapabilities(providerId, config, settings);
  const refined = await refineSourceWithAi(providerId, adapter, config, source, {
    supportsThinkingToggle: Boolean(capabilities.thinking)
  });
  const effectiveSource = refined.source;
  const streamSender = capabilities.streaming && tabId !== undefined && requestId
    ? createBatchedStreamChunkSender(chromeApi, tabId, requestId)
    : undefined;
  let result: Awaited<ReturnType<typeof summarizeSource>>;
  try {
    result = await summarizeSource(providerId, adapter, config, effectiveSource, {
      thinking: capabilities.thinking,
      outputCompressionMode: settings.summaryOutputCompressionMode ?? "off",
      traceId
    }, streamSender?.onChunk);
  } finally {
    streamSender?.flush();
  }
  if (cachePolicy !== "skip") {
    await writePageCache(effectiveSource.url, { source: effectiveSource, summary: result.summary, summaryMeta: result.meta }, {
      sourceMarkdownSameAsText: refined.changed ? true : sourceMarkdownSameAsText,
      pageCacheLimit: settings.pageCacheLimit
    });
  }
  return {
    summary: result.summary,
    meta: result.meta,
    ...(refined.changed ? { cache: { source: effectiveSource, summary: result.summary, summaryMeta: result.meta } } : {})
  };
}
