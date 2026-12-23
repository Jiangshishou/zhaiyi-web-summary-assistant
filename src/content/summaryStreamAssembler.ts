import { isRecord } from "../shared/jsonRead";
import { decodeJsonStringEscapeAt, findFencedJsonStart } from "../shared/partialJson";
import {
  applyCowStreamEvent, compactCowDraftSections, createCowDraftState, normalizeStrictSummaryPoints,
  parseSummaryStreamEventLine, type SummaryCowDraftState, type SummaryStreamChunkProgress, type SummaryStreamEvent
} from "../shared/summaryStreamEvents";
import { finalizeSummary, hasMeaningfulSummary, removeOverviewDuplicatePoints } from "../shared/summaryQuality";
import type { SummaryResult, SummarySection } from "../shared/types";

export type SummaryStreamUpdate =
  | { kind: "final"; summary: SummaryResult }
  | { kind: "draft"; draft: SummaryResult }
  | { kind: "event-overview"; overview: string }
  | { kind: "chunk-progress"; progress: SummaryStreamChunkProgress }
  | { kind: "json-summary"; summary: SummaryResult }
  | { kind: "partial-overview"; overview: string }
  | { kind: "none" };

const OV_KEY = "\"overview\"";
const isWs = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const skipWs = (s: string, p: number): number => { while (p < s.length && isWs(s.charCodeAt(p))) p += 1; return p; };

export class SummaryStreamAssembler {
  private buffer = ""; private preview?: SummaryResult; private draft?: SummaryResult; private overview?: string;
  private chunkProgress?: SummaryStreamChunkProgress; private eventScanOffset = 0; private hasCommittedContent = false;
  private evState: SummaryCowDraftState = createCowDraftState(); private provEv?: SummaryStreamEvent; private provTail?: string;
  private jsonBase = 0; private jsonStart = -1; private jsonPos = 0; private jsonDepth = 0;
  private jsonInStr = false; private jsonEsc = false; private jsonEnd = -1; private lastJsonEnd = -1;
  private ovState: "searching" | "reading" | "closed" = "searching";
  private ovSearchPos = 0; private ovInStr = false; private ovEsc = false; private ovReadPos = 0; private ovAccum = "";

  append(chunk: string): SummaryStreamUpdate {
    if (!chunk) return { kind: "none" };
    this.buffer += chunk;
    const { changed, progressChanged } = this.consumeLines(chunk);
    if (this.hasCommittedContent || (this.provEv && this.provEv.type !== "chunk_progress")) {
      if (!changed) return { kind: "none" };
      const snap = this.provEv ? applyCowStreamEvent(this.evState, this.provEv, true) : this.evState;
      if (!snap.changed) return { kind: "none" };
      const sections = compactCowDraftSections(snap);
      if (snap.finalSummary || snap.done) {
        const ov = snap.overview || this.overview || "";
        const base = snap.finalSummary ?? { title: snap.title ?? "", overview: ov, sections: removeOverviewDuplicatePoints(sections, ov) };
        const finalSummary = this.mergeFallback(base, snap.finalSummary ? { title: snap.finalSummary.title, overview: snap.overview, sections } : base);
        if (!hasMeaningfulSummary(finalSummary)) return { kind: "none" };
        this.preview = finalSummary; this.draft = this.overview = this.chunkProgress = undefined;
        return { kind: "final", summary: finalSummary };
      }
      this.chunkProgress = undefined; this.overview = snap.overview || this.overview;
      this.draft = sections.length ? { title: snap.title ?? "", overview: snap.overview, sections } : undefined;
      return this.draft ? { kind: "draft", draft: this.draft } : { kind: "event-overview", overview: snap.overview };
    }
    if (this.advanceJson()) {
      if (this.jsonEnd === this.lastJsonEnd && this.preview) return { kind: "none" };
      const preview = parseStrictSummary(this.buffer.slice(this.jsonStart, this.jsonEnd));
      if (preview) { this.lastJsonEnd = this.jsonEnd; this.preview = preview; this.overview = this.chunkProgress = undefined; this.ovState = "closed"; return { kind: "json-summary", summary: preview }; }
    }
    if (this.ovState !== "closed") {
      const ov = this.advanceOverview();
      if (ov?.trim() && ov !== this.overview) { this.chunkProgress = undefined; this.overview = ov; return { kind: "partial-overview", overview: ov }; }
    }
    if (progressChanged && !this.preview && !this.draft && !this.overview?.trim()) {
      const latest = this.provEv?.type === "chunk_progress" ? { completed: this.provEv.completed, total: this.provEv.total, ...(this.provEv.stage ? { stage: this.provEv.stage } : {}) } : this.evState.chunkProgress;
      if (latest) { this.chunkProgress = { ...latest }; return { kind: "chunk-progress", progress: this.chunkProgress }; }
    }
    return { kind: "none" };
  }

  mergeFinal(summary: SummaryResult): SummaryResult { return this.mergeFallback(summary); }
  hasPreview(): boolean { return Boolean(this.preview || this.draft || this.overview?.trim() || this.chunkProgress); }
  get previewSummary(): SummaryResult | undefined { return this.preview; }
  get previewDraft(): SummaryResult | undefined { return this.draft; }
  get previewOverview(): string | undefined { return this.overview; }
  get previewChunkProgress(): SummaryStreamChunkProgress | undefined { return this.chunkProgress; }

  reset(): void {
    this.buffer = ""; this.preview = this.draft = this.overview = this.chunkProgress = this.provEv = this.provTail = undefined;
    this.eventScanOffset = 0; this.hasCommittedContent = false; this.evState = createCowDraftState(); this.resetJson(0);
  }

  private resetJson(base: number): void {
    this.jsonBase = this.jsonPos = this.ovSearchPos = this.ovReadPos = base;
    this.jsonStart = this.jsonEnd = this.lastJsonEnd = -1; this.jsonDepth = 0;
    this.jsonInStr = this.jsonEsc = this.ovInStr = this.ovEsc = false; this.ovState = "searching"; this.ovAccum = "";
  }

  private consumeLines(chunk: string): { changed: boolean; progressChanged: boolean } {
    let changed = false, progressChanged = false, off = this.eventScanOffset;
    let buf = this.buffer, len = buf.length;
    if (chunk.indexOf("\n") >= 0) {
      while (off < len) {
        const lf = buf.indexOf("\n", off);
        if (lf < 0) break;
        const ev = parseSummaryStreamEventLine(buf.slice(off, lf > off && buf.charCodeAt(lf - 1) === 13 ? lf - 1 : lf));
        if (ev) {
          this.provEv = undefined; applyCowStreamEvent(this.evState, ev, false);
          if (ev.type === "chunk_progress") progressChanged = true; else this.hasCommittedContent = true;
          changed = true;
        }
        off = lf + 1;
        if (ev?.type === "chunk_progress" && !this.hasCommittedContent && this.jsonStart < off) this.resetJson(off);
        this.provTail = this.provEv = undefined;
      }
      if (this.hasCommittedContent && off > 0) { buf = this.buffer = buf.slice(off); len = buf.length; off = 0; }
      this.eventScanOffset = off;
    }
    let te = len;
    while (te > off && isWs(buf.charCodeAt(te - 1))) te -= 1;
    if (te <= off || buf.charCodeAt(te - 1) !== 125) { this.provEv = this.provTail = undefined; return { changed, progressChanged }; }
    const ts = skipWs(buf, off);
    if (ts >= te || buf.charCodeAt(ts) !== 123) { this.provEv = this.provTail = undefined; return { changed, progressChanged }; }
    const trimmed = buf.slice(ts, te);
    if (trimmed === this.provTail) return { changed, progressChanged };
    this.provTail = trimmed;
    const tailEv = parseSummaryStreamEventLine(trimmed);
    if (tailEv) {
      if (!this.provEv || JSON.stringify(this.provEv) !== JSON.stringify(tailEv)) { this.provEv = tailEv; changed = true; if (tailEv.type === "chunk_progress") progressChanged = true; }
    } else this.provEv = undefined;
    return { changed, progressChanged };
  }

  private advanceJson(): boolean {
    if (this.jsonEnd > 0) return true;
    const buf = this.buffer, len = buf.length;
    if (this.jsonStart < 0) {
      const pos = skipWs(buf, this.jsonBase);
      if (pos >= len) return false;
      const start = findFencedJsonStart(buf, pos);
      if (start < 0) return false;
      this.jsonStart = this.jsonPos = this.ovSearchPos = start; this.jsonDepth = 0; this.jsonInStr = this.jsonEsc = this.ovInStr = this.ovEsc = false;
    }
    let depth = this.jsonDepth, inStr = this.jsonInStr, esc = this.jsonEsc, i = this.jsonPos;
    for (; i < len; i += 1) {
      const c = buf.charCodeAt(i);
      if (inStr) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) inStr = false; continue; }
      if (c === 34) inStr = true; else if (c === 123) depth += 1;
      else if (c === 125 && --depth === 0) { this.jsonEnd = this.jsonPos = i + 1; this.jsonDepth = 0; this.jsonInStr = this.jsonEsc = false; return true; }
    }
    this.jsonPos = i; this.jsonDepth = depth; this.jsonInStr = inStr; this.jsonEsc = esc;
    return false;
  }

  private advanceOverview(): string | undefined {
    if (this.jsonStart < 0) return undefined;
    const buf = this.buffer, len = buf.length;
    if (this.ovState === "searching") {
      let i = this.ovSearchPos, inStr = this.ovInStr, esc = this.ovEsc;
      while (i < len) {
        const c = buf.charCodeAt(i);
        if (inStr) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) inStr = false; i += 1; continue; }
        if (c === 34) {
          if (len - i < OV_KEY.length) {
            if (OV_KEY.startsWith(buf.slice(i))) { this.ovSearchPos = i; this.ovInStr = this.ovEsc = false; return undefined; }
          } else if (buf.startsWith(OV_KEY, i)) {
            let a = skipWs(buf, i + OV_KEY.length);
            if (a >= len) { this.ovSearchPos = i; this.ovInStr = this.ovEsc = false; return undefined; }
            if (buf.charCodeAt(a) === 58) {
              a = skipWs(buf, a + 1);
              if (a >= len) { this.ovSearchPos = i; this.ovInStr = this.ovEsc = false; return undefined; }
              if (buf.charCodeAt(a) === 34) { this.ovState = "reading"; this.ovReadPos = a + 1; this.ovAccum = ""; break; }
            }
            i += OV_KEY.length; continue;
          }
          inStr = true;
        }
        i += 1;
      }
      if (this.ovState === "searching") { this.ovSearchPos = i; this.ovInStr = inStr; this.ovEsc = esc; return undefined; }
    }
    if (this.ovState === "reading") {
      let i = this.ovReadPos;
      while (i < len) {
        const c = buf.charCodeAt(i);
        if (c === 34) { this.ovState = "closed"; i += 1; break; }
        if (c !== 92) { let e = i + 1; while (e < len && buf.charCodeAt(e) !== 92 && buf.charCodeAt(e) !== 34) e += 1; this.ovAccum += buf.slice(i, e); i = e; continue; }
        const dec = decodeJsonStringEscapeAt(buf, i);
        if (!dec) break;
        this.ovAccum += dec.text; i = dec.next;
      }
      this.ovReadPos = i;
    }
    return this.ovState === "closed" ? this.ovAccum : this.ovAccum.trimEnd();
  }

  private mergeFallback(summary: SummaryResult, fb = this.currentDraft()): SummaryResult {
    const stored = this.currentDraft(), merged = fb && stored && fb !== stored ? finalizeSummary(fb, stored) : (fb ?? stored);
    return merged ? finalizeSummary(summary, merged) : summary;
  }

  private currentDraft(): SummaryResult | undefined {
    if (this.draft) return this.draft;
    if (this.preview) return this.overview?.trim() ? { ...this.preview, overview: this.overview } : this.preview;
    return this.overview?.trim() ? { title: "", overview: this.overview, sections: [] } : undefined;
  }
}

function parseStrictSummary(jsonText: string): SummaryResult | undefined {
  try {
    const v: unknown = JSON.parse(jsonText);
    if (!isRecord(v)) return undefined;
    const overview = typeof v.overview === "string" ? v.overview : "";
    const rawSecs: SummarySection[] = Array.isArray(v.sections)
      ? v.sections.flatMap((s) => (isRecord(s) && typeof s.title === "string" ? [{ title: s.title, points: Array.isArray(s.points) ? normalizeStrictSummaryPoints(s.points) : [] }] : []))
      : [];
    const sections = removeOverviewDuplicatePoints(rawSecs, overview);
    return !overview && !sections.length ? undefined : { title: typeof v.title === "string" ? v.title : "", overview, sections };
  } catch { return undefined; }
}
