import { sanitizeFileTitle } from "./panelSummary";

interface SourceTextExport { content: string; filename: string; mime: string; }

export function buildSourceTextFilename(title: string | undefined, isMarkdown: boolean): string {
  return `${sanitizeFileTitle(title ?? "", "当前页面")}.${isMarkdown ? "md" : "txt"}`;
}

export function resolveSourceTextExport(
  source: { title?: string; text?: string; sourceMarkdown?: string } | undefined,
  documentTitle = ""
): SourceTextExport | null {
  const md = source?.sourceMarkdown?.trim() ?? "";
  const isMd = md.length > 0;
  const content = isMd ? md : (source?.text ?? "").trim();
  if (!content) return null;
  return {
    content,
    filename: buildSourceTextFilename(source?.title || documentTitle, isMd),
    mime: isMd ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8"
  };
}
