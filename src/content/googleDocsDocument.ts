const GOOGLE_DOCS_HOST = "docs.google.com";
const DOC_PATH_RE = /^\/document\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+/u;
const TITLE_SUFFIX_RE = /\s*[-–—]\s*Google\s*(?:文档|ドキュメント|Docs)$/u;
const HTML_DOC_RE = /^\s*<(!doctype|html)/iu;

export async function fetchGoogleDocsDocumentText(
  pageUrl: string,
  pageTitle: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ title: string; text: string } | undefined> {
  let exportUrl: string | undefined;
  try {
    const url = new URL(pageUrl);
    const docPath = url.hostname === GOOGLE_DOCS_HOST ? url.pathname.match(DOC_PATH_RE)?.[0] : undefined;
    if (docPath) exportUrl = `https://${GOOGLE_DOCS_HOST}${docPath}/export?format=txt`;
  } catch { /* invalid URL */ }
  if (!exportUrl) return undefined;
  try {
    const response = await fetchImpl(exportUrl, { credentials: "same-origin" });
    if (!response.ok) return undefined;
    const text = (await response.text()).replace(/\r\n?/gu, "\n").split(/\n{2,}/u).map((p) => p.trim()).filter(Boolean).join("\n\n");
    if (!text || HTML_DOC_RE.test(text)) return undefined;
    return { title: pageTitle.replace(TITLE_SUFFIX_RE, "").trim() || "Google 文档", text };
  } catch {
    return undefined;
  }
}
