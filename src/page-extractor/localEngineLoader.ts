import { runEnhancedPageExtraction } from "./engine";
import type { PageExtractorRuntimeApi } from "./entry";

const localApi: PageExtractorRuntimeApi = {
  version: "1",
  extract: runEnhancedPageExtraction
};

/**
 * Loads the enhanced Defuddle + Readability engine directly in test / Node environments.
 * During production content-script bundling (`scripts/build-content.mjs`), this module is
 * aliased to `emptyEngineLoader.ts` so heavy dependencies never enter `assets/content.js`.
 */
export async function loadLocalPageExtractor(): Promise<PageExtractorRuntimeApi | undefined> {
  return localApi;
}
