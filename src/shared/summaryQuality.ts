import type { SummaryPoint, SummaryResult, SummarySection } from "./types";

const PLACEHOLDER_TEXT = new Set([
  "暂无", "暂无总览", "暂无概览", "暂无摘要", "暂无内容", "无可用总览", "无可用概览", "无可用摘要", "无可用内容",
  "没有可用总览", "没有可用概览", "没有可用摘要", "没有可用内容", "无法生成总览", "无法生成概览", "无法生成摘要", "内容不足"
]);
const LEAD_LABEL_RE = /^(?:总览|概览|总结|摘要)\s*[:：]\s*/u;
const PUNCT_RE = /[。！？!?.…；;，,、：:\-—\s]+$/gu;

export const isMeaningfulSummaryText = (text: string | undefined): boolean => {
  const n = (text ?? "").trim().replace(LEAD_LABEL_RE, "").replace(PUNCT_RE, "").trim();
  return Boolean(n) && !PLACEHOLDER_TEXT.has(n);
};
export const hasMeaningfulSummaryPoint = (point: SummaryPoint): boolean =>
  isMeaningfulSummaryText(point.text) || Boolean(point.children?.some(hasMeaningfulSummaryPoint));
export const hasSummaryTree = (summary: SummaryResult | undefined): boolean =>
  Boolean(summary?.sections.some((s) => s.points.length > 0));
export const hasMeaningfulSummary = (summary: SummaryResult | undefined): boolean =>
  Boolean(summary && (isMeaningfulSummaryText(summary.overview) || summary.sections.some((s) => s.points.some(hasMeaningfulSummaryPoint))));
export const hasAnySummaryText = (summary: SummaryResult | undefined): boolean =>
  Boolean(summary && (summary.overview.trim() || summary.sections.some((s) => s.title.trim() || s.points.length > 0)));

const clonePoint = (p: SummaryPoint): SummaryPoint => p.children?.length ? { text: p.text, children: p.children.map(clonePoint) } : { text: p.text };
const cloneSection = (s: SummarySection): SummarySection => ({ title: s.title, points: s.points.map(clonePoint) });
const normalizeKey = (t: string): string => t.trim().replace(/\s+/g, " ");

export function removeOverviewDuplicatePoints(sections: SummarySection[], overview: string): SummarySection[] {
  const key = normalizeKey(overview);
  if (!key) return sections;
  return sections.map((s) => ({ ...s, points: s.points.filter((p) => p.children?.length || normalizeKey(p.text) !== key) })).filter((s) => s.points.length > 0);
}

function prunePoint(point: SummaryPoint): SummaryPoint | undefined {
  const children = point.children?.map(prunePoint).filter((c): c is SummaryPoint => Boolean(c));
  if (isMeaningfulSummaryText(point.text)) return children?.length ? { text: point.text.trim(), children } : { text: point.text.trim() };
  if (!children?.length) return undefined;
  return children.length === 1 ? children[0] : { text: children[0].text, children: children.slice(1) };
}

function meaningfulSectionEntries(sections: SummarySection[]): Array<{ index: number; section: SummarySection }> {
  const out: Array<{ index: number; section: SummarySection }> = [];
  sections.forEach((s, index) => {
    const points = s.points.map(prunePoint).filter((p): p is SummaryPoint => Boolean(p));
    if (points.length) out.push({ index, section: { title: s.title.trim() || "要点", points } });
  });
  return out;
}

/** Finds the first meaningful point or descendant text across summary sections. */
export function firstMeaningfulSummaryPointText(sections: SummarySection[]): string {
  const walk = (p: SummaryPoint): string => {
    if (isMeaningfulSummaryText(p.text)) return p.text.trim();
    for (const c of p.children ?? []) { const t = walk(c); if (t) return t; }
    return "";
  };
  for (const s of sections) for (const p of s.points) { const t = walk(p); if (t) return t; }
  return "";
}

function reconcileOverview(finalOverview: string, draftOverview: string): string {
  const f = finalOverview.trim(), d = draftOverview.trim();
  if (!isMeaningfulSummaryText(d)) return finalOverview;
  if (!isMeaningfulSummaryText(f)) return d;
  return d.length > f.length * 1.3 && !f.includes(d) ? d : finalOverview;
}

function reconcileNodeList(finalList: SummaryPoint[], draftList: SummaryPoint[], compareText: boolean): SummaryPoint[] {
  if (!draftList.length) return finalList;
  if (!finalList.length) return draftList.map(clonePoint);
  const maxLen = Math.max(finalList.length, draftList.length);
  const out: SummaryPoint[] = [];
  for (let i = 0; i < maxLen; i += 1) {
    const fp = finalList[i], dp = draftList[i];
    if (fp && dp) {
      const text = compareText && dp.text.length > fp.text.length ? dp.text : fp.text;
      const children = fp.children?.length || dp.children?.length
        ? reconcileNodeList(fp.children ?? [], dp.children ?? [], true)
        : undefined;
      out.push(children?.length ? { text, children } : { text });
    } else if (dp) {
      if (hasMeaningfulSummaryPoint(dp)) out.push(clonePoint(dp));
    } else if (fp) {
      out.push(clonePoint(fp));
    }
  }
  return out;
}

export function mergeSummaryWithMeaningfulFallback(summary: SummaryResult, fallback?: SummaryResult): SummaryResult {
  const cleanOverview = isMeaningfulSummaryText(summary.overview) ? summary.overview.trim() : "";
  const fallbackOverview = fallback && isMeaningfulSummaryText(fallback.overview) ? fallback.overview.trim() : "";
  const primaryEntries = meaningfulSectionEntries(summary.sections);
  const fallbackSections = fallback ? meaningfulSectionEntries(fallback.sections).map((e) => e.section) : [];
  const primarySections = primaryEntries.map(({ index, section }) => ({
    ...section,
    points: section.points.map((p, pi) => {
      if (p.children?.length) return p;
      const fb = fallback?.sections[index]?.points[pi]?.children?.map(prunePoint).filter((c): c is SummaryPoint => Boolean(c));
      return fb?.length ? { ...p, children: fb } : p;
    })
  }));
  const overview = cleanOverview || fallbackOverview || firstMeaningfulSummaryPointText(primarySections) || firstMeaningfulSummaryPointText(fallbackSections);
  return {
    title: summary.title.trim() || fallback?.title.trim() || "当前页面",
    overview,
    sections: removeOverviewDuplicatePoints(primarySections.length ? primarySections : fallbackSections, overview)
  };
}

export function reconcileSummaryWithStreamDraft(finalSummary: SummaryResult, draft?: SummaryResult): SummaryResult {
  if (!draft) return finalSummary;
  const overview = reconcileOverview(finalSummary.overview, draft.overview);
  const sections: SummarySection[] = [];
  const maxLen = Math.max(finalSummary.sections.length, draft.sections.length);
  for (let i = 0; i < maxLen; i += 1) {
    const fs = finalSummary.sections[i], ds = draft.sections[i];
    if (fs && ds) sections.push({ title: fs.title || ds.title, points: reconcileNodeList(fs.points, ds.points, false) });
    else if (ds && ds.points.some(hasMeaningfulSummaryPoint)) sections.push(cloneSection(ds));
    else if (fs) sections.push(cloneSection(fs));
  }
  return { title: finalSummary.title || draft.title, overview, sections };
}

export function finalizeSummary(summary: SummaryResult, draft?: SummaryResult): SummaryResult {
  const merged = mergeSummaryWithMeaningfulFallback(summary, draft);
  if (!draft) return merged;
  const sanitizedDraft: SummaryResult = {
    title: draft.title.trim(),
    overview: isMeaningfulSummaryText(draft.overview) ? draft.overview.trim() : "",
    sections: meaningfulSectionEntries(draft.sections).map((e) => e.section)
  };
  const reconciled = reconcileSummaryWithStreamDraft(merged, sanitizedDraft);
  return { ...reconciled, sections: removeOverviewDuplicatePoints(reconciled.sections, reconciled.overview) };
}
