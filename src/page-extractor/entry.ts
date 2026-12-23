import { runEnhancedPageExtraction, type PageExtractorRunOptions } from "./engine";
import type { SourcePayload } from "../shared/types";

export interface PageExtractorRuntimeApi {
  readonly version: string;
  extract(doc: Document, url: string, options?: PageExtractorRunOptions): SourcePayload;
}

declare global {
  interface Window {
    __YM_PAGE_EXTRACTOR__?: PageExtractorRuntimeApi;
  }
}

const api: PageExtractorRuntimeApi = {
  version: "1",
  extract: runEnhancedPageExtraction
};

(globalThis as unknown as { __YM_PAGE_EXTRACTOR__?: PageExtractorRuntimeApi }).__YM_PAGE_EXTRACTOR__ = api;
