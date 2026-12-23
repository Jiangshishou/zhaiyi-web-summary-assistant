import type { PageCache } from "../shared/types";
import { prefersReducedMotion } from "./panelDom";

export type SourceSegment = NonNullable<PageCache["source"]["segments"]>[number];
export const MAX_SOURCE_JUMP_SEGMENT_WINDOW = 6, SEGMENT_MATCH_THRESHOLD = 0.28;
const EXCLUDED = new Set(["YM-SUMMARY-PANEL", "SCRIPT", "STYLE", "NOSCRIPT", "NAV", "HEADER", "FOOTER", "ASIDE", "MENU"]);
const SEMANTIC = new Set(["P", "LI", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "TD", "TH", "FIGCAPTION"]);
const CONTAINERS = new Set(["MAIN", "ARTICLE", "SECTION", "DIV"]);
const NORM_RE = /[^\p{Letter}\p{Number}\u3400-\u9fff]+/gu;

function scoreWith(query: string, norm: string, qGrams: Map<number, number>, qChars: Set<number>, seen: Set<number>): number {
  if (!query || !norm) return 0;
  if (norm === query || norm.includes(query)) return 1;
  if (query.includes(norm)) return Math.min(0.95, norm.length / query.length);
  if (query.length > 1 && norm.length > 1) {
    seen.clear(); let ov = 0;
    for (let i = 0; i < norm.length - 1; i += 1) { const g = (norm.charCodeAt(i) << 16) | norm.charCodeAt(i + 1), c = qGrams.get(g); if (c !== undefined && !seen.has(g)) { seen.add(g); ov += c; } }
    if (ov > 0) return ov / (query.length - 1);
  }
  seen.clear(); let ov = 0;
  for (let i = 0; i < norm.length; i += 1) { const c = norm.charCodeAt(i); if (qChars.has(c) && !seen.has(c)) { seen.add(c); ov += 1; } }
  return (ov / qChars.size) * 0.25;
}

export function scrollPageTextIntoView(text: string): void {
  const query = normalizeForMatch(text);
  if (!query || !document.body) return;
  const hasVideo = Boolean(document.querySelector("video")), qGrams = new Map<number, number>(), qChars = new Set<number>(), seen = new Set<number>();
  for (let i = 0; i < query.length; i += 1) { qChars.add(query.charCodeAt(i)); if (i + 1 < query.length) { const g = (query.charCodeAt(i) << 16) | query.charCodeAt(i + 1); qGrams.set(g, (qGrams.get(g) ?? 0) + 1); } }
  let best: { score: number; el: HTMLElement; w: number; len: number } | undefined;
  const isExcl = (el: Element): boolean => {
    const tag = el.tagName, id = el.id, cls = typeof el.className === "string" ? el.className : "";
    if (EXCLUDED.has(tag) || cls.includes("menu") || id.includes("menu")) return true;
    if (el.hasAttributes()) { const r = el.getAttribute("role"), a = el.getAttribute("aria-label"); if (r === "navigation" || r === "menu" || (a && (a.includes("导航") || a.includes("菜单")))) return true; }
    return hasVideo && (tag === "YTD-WATCH-METADATA" || id === "description" || id === "meta" || id.includes("desc") || cls.includes("desc"));
  };
  const evalNode = (el: HTMLElement, raw: string, w: number): void => {
    if (best && best.score === 1 && w < best.w) return;
    const norm = normalizeForMatch(raw); if (!norm || (best && best.score === 1 && w === best.w && norm.length >= best.len)) return;
    const score = scoreWith(query, norm, qGrams, qChars, seen);
    if (!best || (score !== best.score ? score > best.score : w !== best.w ? w > best.w : norm.length < best.len)) best = { score, el, w, len: norm.length };
  };
  const walk = (el: Element, inMain: boolean): boolean => {
    let hasSem = false, direct = "";
    const tag = el.tagName, nextMain = inMain || tag === "ARTICLE" || tag === "MAIN", boost = nextMain ? 2 : 0;
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) { const v = c.nodeValue; if (v && v.length > direct.length) direct = v; }
      else if (c.nodeType === 1 && !isExcl(c as Element)) { const ch = walk(c as Element, nextMain); if (SEMANTIC.has((c as Element).tagName) || ch) hasSem = true; }
    }
    if (el !== document.body && el instanceof HTMLElement) {
      if (SEMANTIC.has(tag)) evalNode(el, el.textContent ?? "", 4 + boost);
      else if (CONTAINERS.has(tag)) { if (!best || best.score < 1 || 2 + boost >= best.w) evalNode(el, hasSem ? direct : (el.textContent ?? ""), 2 + boost); }
      else if (direct) evalNode(el, direct, 1);
    }
    return hasSem;
  };
  walk(document.body, false);
  if (best && best.score >= SEGMENT_MATCH_THRESHOLD && typeof best.el.scrollIntoView === "function")
    best.el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
}

export const isBetterSegmentJumpCandidate = (
  c: { score: number; segment: SourceSegment; textLength: number; windowSize: number },
  b: { score: number; segment: SourceSegment; textLength: number; windowSize: number } | undefined, qLen: number
): boolean => !b || (c.score !== b.score ? c.score > b.score : Math.abs(c.textLength - qLen) !== Math.abs(b.textLength - qLen) ? Math.abs(c.textLength - qLen) < Math.abs(b.textLength - qLen) : c.windowSize !== b.windowSize ? c.windowSize < b.windowSize : c.segment.start < b.segment.start);

export function matchScore(query: string, candidate: string): number {
  const qGrams = new Map<number, number>(), qChars = new Set<number>();
  for (let i = 0; i < query.length; i += 1) { qChars.add(query.charCodeAt(i)); if (i + 1 < query.length) { const g = (query.charCodeAt(i) << 16) | query.charCodeAt(i + 1); qGrams.set(g, (qGrams.get(g) ?? 0) + 1); } }
  return scoreWith(query, candidate, qGrams, qChars, new Set<number>());
}

export function normalizeForMatch(value: string): string {
  let out = "", run = -1;
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57) || (c >= 0x3400 && c <= 0x9fff)) { if (run < 0) run = i; }
    else if (c >= 65 && c <= 90) { if (run >= 0) { out += value.slice(run, i); run = -1; } out += String.fromCharCode(c + 32); }
    else if (c < 128 || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff00 && c <= 0xffef)) { if (run >= 0) { out += value.slice(run, i); run = -1; } }
    else return value.toLowerCase().replace(NORM_RE, "").trim();
  }
  return run === 0 && !out ? value : run >= 0 ? out + value.slice(run) : out;
}

export function orderedNGramMatchScore(query: string, candidate: string): number {
  if (!query) return 0;
  if (query.length === 1) return candidate.length === 1 && query === candidate ? 1 : 0;
  if (candidate.length <= 1) return 0;
  const cGrams = new Set<number>(); let ov = 0;
  for (let i = 0; i < candidate.length - 1; i += 1) cGrams.add((candidate.charCodeAt(i) << 16) | candidate.charCodeAt(i + 1));
  for (let i = 0; i < query.length - 1; i += 1) if (cGrams.has((query.charCodeAt(i) << 16) | query.charCodeAt(i + 1))) ov += 1;
  return ov / (query.length - 1);
}
