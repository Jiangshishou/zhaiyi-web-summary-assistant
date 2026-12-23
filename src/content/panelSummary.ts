import { formatDuration } from "../shared/numberFormat";
import type { PageCache, SummaryPoint } from "../shared/types";

const normalizeLine = (v: string) => v.replace(/\s+/g, " ").trim();
export const stripOverviewLabel = (v: string) => v.replace(/^(?:总结|概览|总览)\s*[:：]\s*/u, "").trim();
export const cloneSummaryPoints = (points: SummaryPoint[]): SummaryPoint[] =>
  points.map((p) => ({ text: p.text, ...(p.children?.length ? { children: cloneSummaryPoints(p.children) } : {}) }));

export function formatSummaryMarkdown(cache?: PageCache, fallbackTitle = "当前页面"): string {
  const summary = cache?.summary;
  if (!summary) return "";
  const source = cache.source;
  const lines = [
    `# ${normalizeLine(summary.title || source.title || fallbackTitle || "当前页面")}`, "", "## 来源",
    `- 标题：${normalizeLine(source.title || fallbackTitle || "当前页面")}`,
    `- 链接：${normalizeLine(source.url)}`,
    `- 内容类型：${normalizeLine(source.sourceKind)}`
  ];
  if (cache.summaryMeta) {
    const ts = cache.summaryMeta.generatedAt;
    const iso = Number.isFinite(ts) && Math.abs(ts) <= 8.64e15 ? new Date(ts).toISOString() : "unknown";
    lines.push(`- 生成：${normalizeLine(cache.summaryMeta.providerId)} / ${normalizeLine(cache.summaryMeta.model)} / ${iso}`);
  }
  const t = cache.summaryMeta?.timing;
  if (t) {
    const parts = [
      `总计 ${formatDuration(t.totalMs)}`,
      ...(t.providerFirstChunkMs !== undefined ? [`首段 ${formatDuration(t.providerFirstChunkMs)}`] : []),
      ...(t.providerDurationMs !== undefined ? [`服务商 ${formatDuration(t.providerDurationMs)}`] : []),
      ...(t.parseDurationMs !== undefined ? [`解析 ${formatDuration(t.parseDurationMs)}`] : []),
      ...(t.mode ? [`模式 ${t.mode}`] : []),
      ...(t.chunkCount !== undefined || t.chunkConcurrency !== undefined ? [`分块 ${t.chunkCount ?? "?"} 段，并发 ${t.chunkConcurrency ?? "?"}`] : []),
      ...(t.chunkDurationMs !== undefined ? [`分块耗时 ${formatDuration(t.chunkDurationMs)}`] : []),
      ...(t.synthesisDurationMs !== undefined ? [`合成 ${formatDuration(t.synthesisDurationMs)}`] : [])
    ];
    lines.push(`- 耗时：${parts.join("、")}`);
  }
  const overview = stripOverviewLabel(summary.overview).split(/\r?\n/u).map(normalizeLine).filter(Boolean).join("\n");
  if (overview) lines.push("", overview);
  const append = (pts: SummaryPoint[], depth: number): void => {
    for (const p of pts) {
      const text = normalizeLine(p.text);
      if (text) lines.push(`${"  ".repeat(depth)}- ${text}`);
      if (p.children?.length) append(p.children, depth + 1);
    }
  };
  for (const s of summary.sections) {
    const title = normalizeLine(s.title);
    if (title) lines.push("", `## ${title}`);
    append(s.points, 0);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export const sanitizeFileTitle = (title: string, fallback = "summary") =>
  title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || fallback;
export const buildMarkdownFilename = (title = "当前页面") => `${sanitizeFileTitle(title, "summary")}.md`;
