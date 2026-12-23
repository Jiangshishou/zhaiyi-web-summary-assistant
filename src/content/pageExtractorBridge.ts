import { sendRuntimeMessage } from "./sendMessage";
import { loadLocalPageExtractor } from "../page-extractor/localEngineLoader";
import type { PageExtractorRuntimeApi } from "../page-extractor/entry";

const getInjectedExtractor = (): PageExtractorRuntimeApi | undefined =>
  (globalThis as unknown as { __YM_PAGE_EXTRACTOR__?: PageExtractorRuntimeApi }).__YM_PAGE_EXTRACTOR__;

const hasChromeRuntime = (): boolean =>
  typeof chrome !== "undefined" && typeof chrome.runtime?.sendMessage === "function";

let pendingEnsure: Promise<PageExtractorRuntimeApi | undefined> | undefined;

/**
 * Ensures the on-demand `assets/page-extractor.js` (Defuddle + Readability + Turndown) bundle
 * is loaded into this isolated world, or falls back to direct local loading in test environments.
 */
export async function ensurePageExtractor(): Promise<PageExtractorRuntimeApi | undefined> {
  const existing = getInjectedExtractor();
  if (existing) return existing;

  if (!pendingEnsure) {
    pendingEnsure = (async () => {
      if (hasChromeRuntime()) {
        try {
          const res = await sendRuntimeMessage({ type: "YM_ENSURE_PAGE_EXTRACTOR" });
          if (res?.ok) {
            const loaded = getInjectedExtractor();
            if (loaded) return loaded;
            console.warn("[YouMind] page-extractor: injected ok but global runtime missing");
          } else {
            console.warn("[YouMind] page-extractor: background injection declined", {
              reason: res?.reason,
              ...(res?.error ? { error: res.error } : {})
            });
          }
        } catch (error) {
          console.warn("[YouMind] page-extractor: ensure request failed", error instanceof Error ? error.message : String(error));
        }
      }
      return loadLocalPageExtractor();
    })().finally(() => {
      pendingEnsure = undefined;
    });
  }
  return pendingEnsure;
}
