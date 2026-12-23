import { isRecord } from "./jsonRead";
import type { SummaryPoint, SummaryResult, SummarySection } from "./types";

export interface SummaryStreamChunkProgress { completed: number; total: number; stage?: string; }
export type SummaryStreamEvent =
  | { type: "overview_delta"; text: string }
  | { type: "section"; index: number; title: string }
  | { type: "point"; section: number; index: number; text: string }
  | { type: "child"; section: number; point: number; index: number; text: string }
  | { type: "chunk_progress"; completed: number; total: number; stage?: string }
  | { type: "done"; title?: string }
  | { type: "final"; summary: SummaryResult };
export interface SummaryCowDraftState {
  title?: string;
  overview: string;
  sparse: Array<SummarySection | undefined>;
  compacted: SummarySection[];
  done?: boolean;
  chunkProgress?: SummaryStreamChunkProgress;
  finalSummary?: SummaryResult;
  changed: boolean;
  secHoles: boolean;
  nestedHoles: boolean;
}

const TRUNCATED_TEXT_RE = /"text"\s*:\s*"([^"]*)$/;
const readIdx = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined);
const clonePt = (p: SummaryPoint): SummaryPoint => ({ ...p, ...(p.children ? { children: p.children.map(clonePt) } : {}) });

export function parseSummaryStreamEventLine(line: string, options?: { strict?: boolean }): SummaryStreamEvent | undefined {
  const t = line.trim();
  if (!t || t.charCodeAt(0) !== 123) return undefined;
  if (t.charCodeAt(t.length - 1) !== 125) {
    if (options?.strict && t.includes('"type":')) throw new Error(`模型返回的摘要 JSON 无法解析：流式事件 JSON 不完整。截断内容预览：${t.slice(0, 200)}`);
    return undefined;
  }
  try { return normalizeEvent(JSON.parse(t) as unknown); }
  catch (error) {
    if (options?.strict) throw new Error(`模型返回的摘要 JSON 无法解析：流式事件 JSON 格式错误。内容预览：${t.length > 200 ? `${t.slice(0, 200)}...` : t}`, { cause: error });
    return undefined;
  }
}

export function parseSummaryStreamEvents(buffer: string, options?: { strict?: boolean }): SummaryStreamEvent[] {
  const events: SummaryStreamEvent[] = [], lines = buffer.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i += 1) {
    try { const ev = parseSummaryStreamEventLine(lines[i], options); if (ev) events.push(ev); }
    catch {
      if (options?.strict) { const m = TRUNCATED_TEXT_RE.exec(lines[i].trim()); if (m?.[1]) events.push({ type: "overview_delta", text: m[1] }); }
      break;
    }
  }
  return events;
}

export interface SummaryStreamDraft {
  title?: string; overview: string; sections: SummarySection[]; done?: boolean;
  chunkProgress?: SummaryStreamChunkProgress; finalSummary?: SummaryResult;
}

const denseArr = <T>(arr: Array<T | undefined>): T[] => arr.filter((x): x is T => x !== undefined);

/** Creates an empty copy-on-write stream draft state for incremental UI previews. */
export const createCowDraftState = (): SummaryCowDraftState => ({
  overview: "", sparse: [], compacted: [], changed: false, secHoles: false, nestedHoles: false
});

function setCowSection(t: SummaryCowDraftState, idx: number, sec: SummarySection): void {
  if (idx > t.sparse.length) t.secHoles = true;
  t.sparse[idx] = sec;
  if (t.secHoles) { t.compacted = denseArr(t.sparse); if (t.compacted.length === t.sparse.length) t.secHoles = false; }
  else { t.compacted = t.sparse.slice() as SummarySection[]; }
}

/** Applies a parsed stream event to a CoW draft state (optionally cloning for provisional tail events). */
export function applyCowStreamEvent(st: SummaryCowDraftState, ev: SummaryStreamEvent, clone: boolean): SummaryCowDraftState {
  const t: SummaryCowDraftState = clone ? { ...st, sparse: st.sparse.slice() } : st;
  switch (ev.type) {
    case "overview_delta": t.overview += ev.text; if (ev.text.trim()) t.changed = true; return t;
    case "section": setCowSection(t, ev.index, { title: ev.title, points: t.sparse[ev.index]?.points ?? [] }); t.changed = true; return t;
    case "point": {
      const ps = t.sparse[ev.section], pts = ps ? ps.points.slice() : [], pp = pts[ev.index];
      if (ev.index > pts.length) t.nestedHoles = true;
      pts[ev.index] = pp?.children ? { text: ev.text, children: pp.children } : { text: ev.text };
      setCowSection(t, ev.section, { title: ps?.title ?? "生成中", points: pts }); t.changed = true; return t;
    }
    case "child": {
      const ps = t.sparse[ev.section], pts = ps ? ps.points.slice() : [], pp = pts[ev.point], ch = pp?.children ? pp.children.slice() : [];
      if (ev.point > pts.length || ev.index > ch.length) t.nestedHoles = true;
      ch[ev.index] = { text: ev.text }; pts[ev.point] = { text: pp?.text ?? "生成中", children: ch };
      setCowSection(t, ev.section, { title: ps?.title ?? "生成中", points: pts }); t.changed = true; return t;
    }
    case "chunk_progress": t.chunkProgress = { completed: ev.completed, total: ev.total, ...(ev.stage ? { stage: ev.stage } : {}) }; t.changed = true; return t;
    case "done": t.done = true; if (ev.title) t.title = ev.title; t.changed = true; return t;
    case "final": t.finalSummary = ev.summary; t.done = true; if (ev.summary.title) t.title = ev.summary.title; t.changed = true; return t;
  }
}

/** Returns dense sections from a CoW draft state without copying when no nested holes exist. */
export const compactCowDraftSections = (st: SummaryCowDraftState): SummarySection[] =>
  !st.nestedHoles ? st.compacted : st.compacted.map((s) => ({
    title: s.title, points: denseArr(s.points).map((p) => (p.children ? { text: p.text, children: denseArr(p.children) } : p))
  }));

export const createSummaryStreamDraft = (): SummaryStreamDraft => ({ overview: "", sections: [] });

export function applySummaryStreamEvent(draft: SummaryStreamDraft, ev: SummaryStreamEvent): boolean {
  switch (ev.type) {
    case "overview_delta": draft.overview += ev.text; return ev.text.trim().length > 0;
    case "section": draft.sections[ev.index] = { title: ev.title, points: draft.sections[ev.index]?.points ?? [] }; return true;
    case "point": { const s = (draft.sections[ev.section] ??= { title: "生成中", points: [] }); s.points[ev.index] = { text: ev.text, children: s.points[ev.index]?.children }; return true; }
    case "child": { const s = (draft.sections[ev.section] ??= { title: "生成中", points: [] }), p = (s.points[ev.point] ??= { text: "生成中" }); (p.children ??= [])[ev.index] = { text: ev.text }; return true; }
    case "chunk_progress": draft.chunkProgress = { completed: ev.completed, total: ev.total, ...(ev.stage ? { stage: ev.stage } : {}) }; return true;
    case "done": draft.done = true; if (ev.title) draft.title = ev.title; return true;
    case "final": draft.finalSummary = ev.summary; draft.done = true; if (ev.summary.title) draft.title = ev.summary.title; return true;
  }
}

export function cloneSummaryStreamDraft(d: SummaryStreamDraft): SummaryStreamDraft {
  return {
    ...(d.title !== undefined ? { title: d.title } : {}), overview: d.overview,
    sections: d.sections.map((s) => ({ title: s.title, points: s.points.map(clonePt) })),
    ...(d.done ? { done: true } : {}), ...(d.chunkProgress ? { chunkProgress: { ...d.chunkProgress } } : {}),
    ...(d.finalSummary ? { finalSummary: d.finalSummary } : {})
  };
}

export function buildSummaryDraftFromEvents(events: SummaryStreamEvent[]): SummaryStreamDraft | undefined {
  const draft = createSummaryStreamDraft();
  let changed = false;
  for (let i = 0; i < events.length; i += 1) changed = applySummaryStreamEvent(draft, events[i]) || changed;
  if (!changed) return undefined;
  compactSummaryStreamDraft(draft);
  return draft;
}

export function compactSummaryStreamDraft(draft: SummaryStreamDraft): void {
  draft.sections = draft.sections.filter(Boolean);
  for (let i = 0; i < draft.sections.length; i += 1) {
    const pts = (draft.sections[i].points = draft.sections[i].points.filter(Boolean));
    for (let j = 0; j < pts.length; j += 1) if (pts[j].children) pts[j].children = pts[j].children!.filter(Boolean);
  }
}

function normalizeEvent(v: unknown): SummaryStreamEvent | undefined {
  if (!isRecord(v) || typeof v.type !== "string") return undefined;
  switch (v.type) {
    case "overview_delta": return typeof v.text === "string" ? { type: "overview_delta", text: v.text } : undefined;
    case "section": { const i = readIdx(v.index); return i !== undefined && typeof v.title === "string" ? { type: "section", index: i, title: v.title } : undefined; }
    case "point": { const s = readIdx(v.section), i = readIdx(v.index); return s !== undefined && i !== undefined && typeof v.text === "string" ? { type: "point", section: s, index: i, text: v.text } : undefined; }
    case "child": { const s = readIdx(v.section), p = readIdx(v.point), i = readIdx(v.index); return s !== undefined && p !== undefined && i !== undefined && typeof v.text === "string" ? { type: "child", section: s, point: p, index: i, text: v.text } : undefined; }
    case "chunk_progress": {
      const completed = readIdx(v.completed) ?? readIdx(v.done), total = typeof v.total === "number" && Number.isInteger(v.total) && v.total > 0 ? v.total : undefined;
      if (completed === undefined || total === undefined) return undefined;
      const stage = typeof v.stage === "string" && v.stage.trim() ? v.stage.trim() : undefined;
      return { type: "chunk_progress", completed, total, ...(stage ? { stage } : {}) };
    }
    case "done": { const title = typeof v.title === "string" && v.title.trim() ? v.title.trim() : undefined; return title ? { type: "done", title } : { type: "done" }; }
    case "final": {
      const s = v.summary;
      if (!isRecord(s) || typeof s.title !== "string" || typeof s.overview !== "string" || !Array.isArray(s.sections)) return undefined;
      const sections: SummarySection[] = [];
      for (const sec of s.sections) if (isRecord(sec) && typeof sec.title === "string" && Array.isArray(sec.points)) sections.push({ title: sec.title, points: normalizeStrictSummaryPoints(sec.points) });
      return { type: "final", summary: { title: s.title, overview: s.overview, sections } };
    }
    default: return undefined;
  }
}

/** Recursively normalizes strict-typed summary point arrays from decoded JSON payloads. */
export function normalizeStrictSummaryPoints(raw: unknown[]): SummaryPoint[] {
  const out: SummaryPoint[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.text !== "string") continue;
    const ch = Array.isArray(item.children) ? normalizeStrictSummaryPoints(item.children) : undefined;
    out.push(ch?.length ? { text: item.text, children: ch } : { text: item.text });
  }
  return out;
}
