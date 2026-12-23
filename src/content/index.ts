import { YouMindSummaryPanel } from "./panel";
import type { TabRequest, TabResponse } from "../shared/messages";

type SummaryPanelMessageHandler = (message: TabRequest, sender: chrome.runtime.MessageSender, sendResponse: (response: TabResponse) => void) => true | undefined;

declare global {
  interface Window {
    __ymSummaryContentLoaded?: boolean;
    __ymSummaryContentVersion?: string;
    __ymSummaryMessageListenerAttached?: boolean;
    __ymSummaryMessageHandler?: SummaryPanelMessageHandler;
    __ymSummaryPanel?: YouMindSummaryPanel;
  }
}

const contentVersion = chrome.runtime.getManifest().version;
window.__ymSummaryMessageHandler = handleMessage;

if (window.__ymSummaryMessageListenerAttached !== true && window.__ymSummaryContentLoaded !== true) {
  chrome.runtime.onMessage.addListener((msg: TabRequest, sender, sendResponse: (r: TabResponse) => void) => window.__ymSummaryMessageHandler?.(msg, sender, sendResponse));
  window.__ymSummaryMessageListenerAttached = true;
}
window.__ymSummaryContentLoaded = true;
window.__ymSummaryContentVersion = contentVersion;

function respondAsync(promise: Promise<void>, sendResponse: (response: TabResponse) => void): true {
  void promise.then(() => sendResponse({ ok: true }), (error: unknown) => sendResponse({ error: error instanceof Error ? error.message : String(error) }));
  return true;
}

function handleMessage(message: TabRequest, _sender: chrome.runtime.MessageSender, sendResponse: (response: TabResponse) => void): true | undefined {
  if (message.type === "YM_OPEN_PANEL") return respondAsync(ensurePanel().open(message.autoSummarize, { animate: message.animate !== false }), sendResponse);
  if (message.type === "YM_TOGGLE_PANEL") {
    if (message.extensionVersion && message.extensionVersion !== contentVersion) { sendResponse({ ok: false, versionMismatch: true }); return undefined; }
    const panel = ensurePanel();
    if (panel.isOpen()) { void panel.toggle(); sendResponse({ ok: true }); return undefined; }
    return respondAsync(panel.toggle(), sendResponse);
  }
  if (message.type === "YM_STREAM_CHUNK") {
    const mounted = window.__ymSummaryPanel;
    if (message.requestId && mounted?.element.isConnected) mounted.appendStreamChunk(message.chunk, message.requestId);
  }
  return undefined;
}

function ensurePanel(): YouMindSummaryPanel {
  const mounted = window.__ymSummaryPanel;
  if (mounted?.element.isConnected) return mounted;
  const host = document.querySelector<HTMLElement>('ym-summary-panel[data-ym-summary-panel-host="true"]') ?? document.createElement("ym-summary-panel");
  host.dataset.ymSummaryPanelHost = "true";
  const panel = new YouMindSummaryPanel(host);
  window.__ymSummaryPanel = panel;
  if (!host.isConnected) document.documentElement.append(host);
  return panel;
}
