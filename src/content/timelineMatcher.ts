import type { SourceSegment } from "./sourceJump";
import { normalizeForMatch, isBetterSegmentJumpCandidate, MAX_SOURCE_JUMP_SEGMENT_WINDOW as MAX_W, SEGMENT_MATCH_THRESHOLD as THRESH } from "./sourceJump";

interface CandidateMatch { score: number; segment: SourceSegment; textLength: number; windowSize: number; }
const pop32 = (x: number): number => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
const pushMap = (m: Map<number, number[]>, k: number, v: number) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
const sumBits = (lo: number, hi: number, w: Int32Array): number => {
  let ov = 0; for (let x = lo; x; x ^= x & -x) ov += w[31 - Math.clz32(x & -x)]; for (let x = hi; x; x ^= x & -x) ov += w[63 - Math.clz32(x & -x)]; return ov;
};

/** Iterative rare-bigram intersection + prefix-filter + 64-bit bitmask TimelineMatcher. */
export class TimelineMatcher {
  private readonly segments: SourceSegment[]; private readonly normSegs: string[];
  private readonly prefixLen: Int32Array; private readonly prevNonEmpty: Int32Array;
  private readonly segPostings = new Map<number, number[]>(); private readonly bndPostings = new Map<number, number[]>(); private readonly singleCharSegs = new Map<number, number[]>();
  private readonly segLo: Uint32Array; private readonly segHi: Uint32Array; private readonly bndLo: Uint32Array; private readonly bndHi: Uint32Array;
  private readonly segMark: Int32Array; private readonly bndMark: Int32Array; private readonly startMark: Int32Array; private readonly probeMark: Int32Array;
  private readonly seenW = new Set<number>(); private readonly cache = new Map<string, SourceSegment | undefined>(); private stamp = 0; private pStamp = 0;

  constructor(segments: SourceSegment[]) {
    const n = segments.length; this.segments = segments; this.normSegs = new Array<string>(n);
    this.prefixLen = new Int32Array(n + 1); this.prevNonEmpty = new Int32Array(n).fill(-1);
    this.segLo = new Uint32Array(n); this.segHi = new Uint32Array(n); this.bndLo = new Uint32Array(n); this.bndHi = new Uint32Array(n);
    this.segMark = new Int32Array(n); this.bndMark = new Int32Array(n); this.startMark = new Int32Array(n); this.probeMark = new Int32Array(n);
    for (let k = 0, prevK = -1, prevLast = 0; k < n; k += 1) {
      const s = normalizeForMatch(segments[k].text); this.normSegs[k] = s; this.prefixLen[k + 1] = this.prefixLen[k] + s.length;
      if (!s.length) continue;
      if (s.length === 1) pushMap(this.singleCharSegs, s.charCodeAt(0), k);
      else { this.seenW.clear(); for (let i = 0; i < s.length - 1; i += 1) { const g = (s.charCodeAt(i) << 16) | s.charCodeAt(i + 1); if (!this.seenW.has(g)) { this.seenW.add(g); pushMap(this.segPostings, g, k); } } }
      if (prevK >= 0 && k - prevK < MAX_W) { this.prevNonEmpty[k] = prevK; pushMap(this.bndPostings, (prevLast << 16) | s.charCodeAt(0), k); }
      prevK = k; prevLast = s.charCodeAt(s.length - 1);
    }
  }

  match(text: string): SourceSegment | undefined {
    const query = normalizeForMatch(text);
    if (!query) return undefined;
    if (this.cache.has(query)) return this.cache.get(query);
    const n = this.segments.length, prefixLen = this.prefixLen, prevNonEmpty = this.prevNonEmpty;
    if (!n) { this.cache.set(query, undefined); return undefined; }
    let best: CandidateMatch | undefined, bestIdx = -1;
    const consider = (s: number, e: number, wLen: number, score: number): void => {
      if (score < THRESH || (best && score < best.score)) return;
      const wIdx = s * MAX_W + (e - s), cand: CandidateMatch = { score, segment: this.segments[s], textLength: wLen, windowSize: e - s + 1 };
      if (isBetterSegmentJumpCandidate(cand, best, query.length) ||
        (best && cand.score === best.score && Math.abs(wLen - query.length) === Math.abs(best.textLength - query.length) && cand.windowSize === best.windowSize && cand.segment.start === best.segment.start && wIdx < bestIdx)) { best = cand; bestIdx = wIdx; }
    };
    const scoreWin = (s: number, e: number, wLen: number, score: number): void => {
      if (wLen < query.length && (score >= THRESH || wLen / query.length >= THRESH)) { let wt = ""; for (let k = s; k <= e; k += 1) wt += this.normSegs[k]; if (query.includes(wt)) score = Math.min(0.95, wLen / query.length); }
      consider(s, e, wLen, score);
    };
    if (query.length === 1) {
      for (let s = 0; s < n; s += 1) for (let e = s, hit = false, lim = Math.min(n, s + MAX_W); e < lim; e += 1) { if (!hit && this.normSegs[e].includes(query)) hit = true; if (hit) consider(s, e, prefixLen[e + 1] - prefixLen[s], 1); }
      const res = best?.segment; this.cache.set(query, res); return res;
    }
    const totalGrams = query.length - 1, qGrams = new Map<number, number>(), qSt = ++this.stamp, startMark = this.startMark, seenW = this.seenW;
    for (let i = 0; i < totalGrams; i += 1) { const g = (query.charCodeAt(i) << 16) | query.charCodeAt(i + 1); qGrams.set(g, (qGrams.get(g) ?? 0) + 1); }
    const items: Array<{ g: number; w: number; sp?: number[]; bp?: number[]; df: number }> = [];
    for (const [g, w] of qGrams) { const sp = this.segPostings.get(g), bp = this.bndPostings.get(g); items.push({ g, w, sp, bp, df: (sp?.length ?? 0) + (bp?.length ?? 0) }); }
    items.sort((a, b) => a.df - b.df);
    const m = items.length, suffixW = new Int32Array(m + 1);
    for (let i = m - 1; i >= 0; i -= 1) suffixW[i] = suffixW[i + 1] + items[i].w;
    const needOv = (): number => { const ms = best ? best.score : THRESH, nb = Math.ceil(ms * totalGrams - 1e-9); return ms > 0.95 ? nb : Math.min(nb, Math.max(1, Math.ceil(ms * query.length - 1e-9) - 1)); };
    const forItemStarts = (it: { sp?: number[]; bp?: number[] }, fn: (s: number) => void) => {
      if (it.sp) for (let i = 0; i < it.sp.length; i += 1) for (let k = it.sp[i], s = Math.max(0, k - MAX_W + 1); s <= k; s += 1) fn(s);
      if (it.bp) for (let i = 0; i < it.bp.length; i += 1) for (let k = it.bp[i], s = Math.max(0, k - MAX_W + 1), pe = prevNonEmpty[k]; s <= pe; s += 1) fn(s);
    };
    const evalStart = (s: number): void => {
      startMark[s] = qSt; seenW.clear();
      for (let e = s, lim = Math.min(n, s + MAX_W), ov = 0, prevCh = 0; e < lim; e += 1) {
        const str = this.normSegs[e];
        if (str.length) {
          if (prevCh) { const bg = (prevCh << 16) | str.charCodeAt(0), c = qGrams.get(bg); if (c !== undefined && !seenW.has(bg)) { seenW.add(bg); ov += c; } }
          for (let i = 0; i < str.length - 1; i += 1) { const g = (str.charCodeAt(i) << 16) | str.charCodeAt(i + 1), c = qGrams.get(g); if (c !== undefined && !seenW.has(g)) { seenW.add(g); ov += c; } }
          prevCh = str.charCodeAt(str.length - 1);
        }
        const wLen = prefixLen[e + 1] - prefixLen[s];
        if (ov > 0) { scoreWin(s, e, wLen, ov / totalGrams); if (ov === totalGrams && wLen >= query.length) break; }
      }
    };
    let p = 0; while (p < m && items[p].df === 0) p += 1;
    if (p + 1 < m && suffixW[p] >= needOv() && items[p].df > 8) {
      const pm = this.probeMark; let curSt = ++this.pStamp, hits: number[] = [];
      forItemStarts(items[p], (s) => { if (pm[s] !== curSt) { pm[s] = curSt; hits.push(s); } });
      for (let q = p + 1; q < m && hits.length > 6 && items[q].df <= 600; q += 1) {
        const nextSt = ++this.pStamp, nextHits: number[] = [];
        forItemStarts(items[q], (s) => { if (pm[s] === curSt) { pm[s] = nextSt; nextHits.push(s); } });
        curSt = nextSt; hits = nextHits; if (!hits.length) break;
      }
      for (let i = 0; i < hits.length; i += 1) if (startMark[hits[i]] !== qSt) evalStart(hits[i]);
      if (best && needOv() >= suffixW[p]) { const res = best.segment; this.cache.set(query, res); return res; }
    }
    for (; p < m; p += 1) {
      if (suffixW[p] < needOv()) break;
      if (items[p].df > 128 && m - p <= 64) break;
      forItemStarts(items[p], (s) => { if (startMark[s] !== qSt) evalStart(s); });
    }
    if (p < m && suffixW[p] >= needOv()) {
      const rem = m - p, weights = new Int32Array(rem), { segLo, segHi, bndLo, bndHi, segMark, bndMark } = this; let allUnit = true;
      for (let b = 0; b < rem; b += 1) {
        const { w, sp, bp } = items[p + b]; weights[b] = w; if (w > 1) allUnit = false;
        const isHi = b >= 32, mask = 1 << (isHi ? b - 32 : b);
        if (sp) for (let i = 0; i < sp.length; i += 1) { const k = sp[i]; if (segMark[k] !== qSt) { segMark[k] = qSt; segLo[k] = segHi[k] = 0; } if (isHi) segHi[k] |= mask; else segLo[k] |= mask; }
        if (bp) for (let i = 0; i < bp.length; i += 1) { const k = bp[i]; if (bndMark[k] !== qSt) { bndMark[k] = qSt; bndLo[k] = bndHi[k] = 0; } if (isHi) bndHi[k] |= mask; else bndLo[k] |= mask; }
      }
      for (let s = 0; s < n; s += 1) if (startMark[s] !== qSt) for (let e = s, lim = Math.min(n, s + MAX_W), wLo = 0, wHi = 0; e < lim; e += 1) {
        if (segMark[e] === qSt) { wLo |= segLo[e]; wHi |= segHi[e]; }
        if (e > s && bndMark[e] === qSt && prevNonEmpty[e] >= s) { wLo |= bndLo[e]; wHi |= bndHi[e]; }
        if ((wLo | wHi) === 0) continue;
        const ov = allUnit ? pop32(wLo) + pop32(wHi) : sumBits(wLo, wHi, weights);
        if (ov >= needOv()) scoreWin(s, e, prefixLen[e + 1] - prefixLen[s], ov / totalGrams);
      }
    }
    if (query.length <= 3 && this.singleCharSegs.size > 0 && Math.min(0.95, 1 / query.length) >= THRESH) {
      const sc = Math.min(0.95, 1 / query.length);
      for (let i = 0; i < query.length; i += 1) for (const k of this.singleCharSegs.get(query.charCodeAt(i)) ?? [])
        for (let s = Math.max(0, k - MAX_W + 1); s <= k; s += 1) for (let e = k, lim = Math.min(n, s + MAX_W); e < lim; e += 1) if (prefixLen[e + 1] - prefixLen[s] === 1) consider(s, e, 1, sc);
    }
    const res = best?.segment; this.cache.set(query, res); return res;
  }
}
