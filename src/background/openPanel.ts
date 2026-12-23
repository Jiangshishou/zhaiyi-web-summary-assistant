import type { TabRequest } from "../shared/messages";
import { isErrorResponse } from "../shared/errorResponse";

type TabLike = Pick<chrome.tabs.Tab, "id" | "url" | "pendingUrl">;
export type OpenPanelChromeApi = {
  runtime?: { getManifest(): { version: string } };
  tabs: { query(queryInfo: chrome.tabs.QueryInfo): Promise<TabLike[]>; sendMessage(tabId: number, message: TabRequest): Promise<unknown> };
  scripting: { executeScript(details: { target: { tabId: number }; files: string[] }): Promise<unknown> };
  action: {
    setBadgeText(details: { tabId?: number; text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { tabId?: number; color: string }): Promise<void>;
    setTitle(details: { tabId?: number; title: string }): Promise<void>;
  };
};
type OpenPanelResult = { ok: true; injected: boolean } | { ok: false; reason: "missing-tab" | "unsupported-url" | "inject-failed"; error?: unknown };

const OPEN_TITLE = "生成摘要";
const UNSUPPORTED_TITLE = "这个页面不能用摘意，请在普通网页上试";
const INJECT_FAILED_TITLE = "无法在这个页面打开浮窗，请刷新后重试";

const isVersionMismatch = (r: unknown): boolean => typeof r === "object" && r !== null && (r as { versionMismatch?: unknown }).versionMismatch === true;
const isMissingReceiver = (e: unknown): boolean => {
  const m = e instanceof Error ? e.message : String(e);
  return m.includes("Receiving end does not exist") || m.includes("Could not establish connection");
};
const setActionState = async (api: OpenPanelChromeApi, tabId: number, warningTitle?: string) => {
  try {
    await Promise.all(warningTitle
      ? [api.action.setBadgeBackgroundColor({ tabId, color: "#d97706" }), api.action.setBadgeText({ tabId, text: "!" }), api.action.setTitle({ tabId, title: warningTitle })]
      : [api.action.setBadgeText({ tabId, text: "" }), api.action.setTitle({ tabId, title: OPEN_TITLE })]);
  } catch { /* best-effort badge update */ }
};

function withExtensionVersion(api: OpenPanelChromeApi, message: TabRequest): TabRequest {
  if (message.type !== "YM_TOGGLE_PANEL" || message.extensionVersion) return message;
  const v = api.runtime?.getManifest?.().version || (typeof chrome !== "undefined" && typeof chrome.runtime?.getManifest === "function" ? chrome.runtime.getManifest().version : undefined);
  return typeof v === "string" && v ? { ...message, extensionVersion: v } : message;
}

export async function openPanelInTab(api: OpenPanelChromeApi, tab: TabLike | undefined, message: TabRequest): Promise<OpenPanelResult> {
  if (!tab?.id) return { ok: false, reason: "missing-tab" };
  if (!isInjectableTabUrl(tab.url ?? tab.pendingUrl ?? "")) {
    await setActionState(api, tab.id, UNSUPPORTED_TITLE);
    return { ok: false, reason: "unsupported-url" };
  }
  const outbound = withExtensionVersion(api, message);
  if (outbound.type === "YM_TOGGLE_PANEL") {
    try {
      const res = await api.tabs.sendMessage(tab.id, outbound);
      if (isErrorResponse(res)) { await setActionState(api, tab.id, INJECT_FAILED_TITLE); return { ok: false, reason: "inject-failed", error: new Error(res.error) }; }
      if (!isVersionMismatch(res)) { await setActionState(api, tab.id); return { ok: true, injected: false }; }
    } catch { /* proceed to inject */ }
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try { await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["assets/content.js"] }); }
    catch (error) { await setActionState(api, tab.id, INJECT_FAILED_TITLE); return { ok: false, reason: "inject-failed", error }; }
    try {
      const res = await api.tabs.sendMessage(tab.id, outbound);
      if (isErrorResponse(res)) throw new Error(res.error);
      if (isVersionMismatch(res)) throw new Error("Content script version mismatch after injection");
      await setActionState(api, tab.id);
      return { ok: true, injected: true };
    } catch (error) {
      if (attempt === 0 && isMissingReceiver(error)) continue;
      await setActionState(api, tab.id, INJECT_FAILED_TITLE);
      return { ok: false, reason: "inject-failed", error };
    }
  }
  return { ok: false, reason: "inject-failed" };
}

export function isInjectableTabUrl(url: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol === "file:") return true;
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.hostname !== "chromewebstore.google.com" && !(u.hostname === "chrome.google.com" && u.pathname.startsWith("/webstore"));
  } catch { return false; }
}
