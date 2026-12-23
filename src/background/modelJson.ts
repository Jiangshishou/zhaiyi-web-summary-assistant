type ParseModelJsonOptions = { prefer?: (value: unknown) => boolean; errorPrefix: string };
const F_ESC = 1, F_TRAIL = 2, F_KEY = 4, F_COLON = 8, F_COMMA = 16;
const PLANS = [31, 3, 2, 1, 18, 19, 6, 7, 10, 11, 14, 15];
const isWs = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isAlpha = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isIdStart = (c: number) => isAlpha(c) || c === 95;
const isIdChar = (c: number) => isIdStart(c) || (c >= 48 && c <= 57);
const isNum = (c: number) => (c >= 48 && c <= 57) || c === 101 || c === 69 || c === 46 || c === 43 || c === 45;
const isValStart = (c: number) => c === 34 || c === 123 || c === 91 || c === 45 || (c >= 48 && c <= 57) || c === 116 || c === 102 || c === 110;
const skipWs = (s: string, p: number): number => { while (p < s.length && isWs(s.charCodeAt(p))) p += 1; return p; };

function unwrapFence(trimmed: string): string | undefined {
  if (!trimmed.startsWith("```")) return undefined;
  let i = 3; while (i < trimmed.length && isAlpha(trimmed.charCodeAt(i))) i += 1;
  i = skipWs(trimmed, i);
  const end = trimmed.lastIndexOf("```");
  return (end > i ? trimmed.slice(i, end) : trimmed.slice(i)).trim() || undefined;
}

export function parseModelJson(raw: string, options: ParseModelJsonOptions): unknown {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error(`${options.errorPrefix}：模型返回内容为空`);
  const fast = trimmed.startsWith("{") || trimmed.startsWith("[") ? trimmed : unwrapFence(trimmed);
  if (fast && (fast.startsWith("{") || fast.startsWith("["))) {
    try { const parsed = JSON.parse(fast) as unknown; if (!options.prefer || options.prefer(parsed)) return parsed; } catch { /* fallback */ }
  }
  let firstParsed: unknown, lastError: unknown;
  const seen = new Set<string>();
  const tryParse = (cand: string): { ok: boolean; val?: unknown } => {
    if (seen.has(cand)) return { ok: false };
    seen.add(cand);
    try {
      const parsed = JSON.parse(cand) as unknown;
      firstParsed ??= parsed;
      if (!options.prefer || options.prefer(parsed)) return { ok: true, val: parsed };
    } catch (e) { lastError = e; }
    return { ok: false };
  };
  for (const text of extractCandidates(raw)) {
    const r0 = tryParse(text); if (r0.ok) return r0.val;
    for (let p = 0; p < PLANS.length; p += 1) {
      const rep = repairSinglePass(text, PLANS[p]);
      if (rep !== text) { const r = tryParse(rep); if (r.ok) return r.val; }
    }
  }
  if (firstParsed !== undefined) return firstParsed;
  throw new Error(`${options.errorPrefix}：${lastError instanceof Error ? lastError.message : String(lastError ?? "没有找到 JSON 对象")}`);
}

function isNextPropKey(src: string, start: number): boolean {
  const len = src.length;
  let pos = skipWs(src, start);
  if (pos >= len) return false;
  const c = src.charCodeAt(pos);
  if (c === 125) return false;
  if (c === 34) {
    pos += 1;
    for (let esc = false; pos < len; pos += 1) { const nc = src.charCodeAt(pos); if (esc) esc = false; else if (nc === 92) esc = true; else if (nc === 34) { pos += 1; break; } }
  } else if (isIdStart(c)) { pos += 1; while (pos < len && isIdChar(src.charCodeAt(pos))) pos += 1; }
  else return false;
  pos = skipWs(src, pos);
  return pos < len && src.charCodeAt(pos) === 58;
}

function repairSinglePass(src: string, flags: number): string {
  const len = src.length, parts: string[] = [], stack: number[] = [];
  let seg = 0, dirty = false;
  const flush = (end: number, ins: string) => { if (end > seg) parts.push(src.slice(seg, end)); if (ins) parts.push(ins); dirty = true; };
  const maybeQuoteKey = (afterDelim: number): number => {
    if (!(flags & F_KEY)) return -1;
    const ks = skipWs(src, afterDelim);
    if (ks >= len || !isIdStart(src.charCodeAt(ks))) return -1;
    let ke = ks + 1; while (ke < len && isIdChar(src.charCodeAt(ke))) ke += 1;
    const after = skipWs(src, ke);
    if (after >= len || src.charCodeAt(after) !== 58) return -1;
    flush(ks, `"${src.slice(ks, ke)}"`); seg = ke; return ke - 1;
  };
  const maybeComma = (afterPos: number): number => {
    if ((flags & F_COMMA) && stack[stack.length - 1] === 1 && isNextPropKey(src, afterPos)) {
      flush(afterPos, ","); seg = afterPos; stack[stack.length - 1] = 2; return maybeQuoteKey(afterPos);
    }
    return -1;
  };
  for (let i = 0; i < len; i += 1) {
    const c = src.charCodeAt(i);
    if (c === 34) {
      const strStart = i; i += 1;
      for (let esc = false; i < len; i += 1) {
        const sc = src.charCodeAt(i);
        if (esc) { esc = false; continue; }
        if (sc === 92) { esc = true; continue; }
        if (sc === 34) break;
        if ((flags & F_ESC) && sc < 32) { flush(i, sc === 10 ? "\\n" : sc === 13 ? "\\r" : sc === 9 ? "\\t" : `\\u${sc.toString(16).padStart(4, "0")}`); seg = i + 1; }
      }
      const after = i + 1, top = stack[stack.length - 1];
      if ((flags & F_COLON) && top === 2) {
        const next = skipWs(src, after);
        if (next < len && src.charCodeAt(next) !== 58 && isValStart(src.charCodeAt(next))) { flush(next, ":"); seg = next; stack[stack.length - 1] = 1; i = next - 1; continue; }
      }
      if ((flags & F_COMMA) && top === 1) {
        let prev = strStart - 1; while (prev >= 0 && isWs(src.charCodeAt(prev))) prev -= 1;
        if (prev < 0 || (src.charCodeAt(prev) !== 123 && src.charCodeAt(prev) !== 44)) { const j = maybeComma(after); if (j >= 0) i = j; }
      }
      continue;
    }
    if (c === 44) {
      if (flags & F_TRAIL) { const next = skipWs(src, i + 1); if (next < len && (src.charCodeAt(next) === 125 || src.charCodeAt(next) === 93)) { flush(i, ""); seg = i + 1; continue; } }
      if (stack[stack.length - 1] === 1) stack[stack.length - 1] = 2;
      const j = maybeQuoteKey(i + 1); if (j >= 0) i = j; continue;
    }
    if (c === 123) { stack.push(2); const j = maybeQuoteKey(i + 1); if (j >= 0) i = j; }
    else if (c === 91) stack.push(0);
    else if (c === 125 || c === 93) { stack.pop(); const j = maybeComma(i + 1); if (j >= 0) i = j; }
    else if (c === 58) { if (stack[stack.length - 1] === 2) stack[stack.length - 1] = 1; }
    else if (isNum(c) && (i + 1 >= len || !isNum(src.charCodeAt(i + 1)))) { const j = maybeComma(i + 1); if (j >= 0) i = j; }
    else if (isAlpha(c)) {
      const ws = i; while (i + 1 < len && isAlpha(src.charCodeAt(i + 1))) i += 1;
      const w = src.slice(ws, i + 1);
      if (w === "true" || w === "false" || w === "null") { const j = maybeComma(i + 1); if (j >= 0) i = j; }
    }
  }
  if (!dirty) return src;
  if (seg < len) parts.push(src.slice(seg));
  return parts.join("");
}

function extractCandidates(raw: string): string[] {
  const out = new Set<string>(), add = (v: string) => { const t = v.trim(); if (t) out.add(t); };
  const f = raw.indexOf("```");
  if (f >= 0) {
    let b = f + 3; while (b < raw.length && isAlpha(raw.charCodeAt(b))) b += 1;
    const e = raw.indexOf("```", b); if (e > b) add(raw.slice(b, e));
  }
  for (const [o, c] of [["{", "}"], ["[", "]"]] as const) {
    const i = raw.indexOf(o), j = raw.lastIndexOf(c); if (i >= 0 && j > i) add(raw.slice(i, j + 1));
  }
  for (let i = 0, start = -1, depth = 0, inStr = false, esc = false; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (inStr) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) inStr = false; continue; }
    if (c === 34) { inStr = true; continue; }
    if (c === 123 || c === 91) { if (depth === 0) start = i; depth += 1; }
    else if ((c === 125 || c === 93) && depth > 0 && --depth === 0 && start >= 0) { add(raw.slice(start, i + 1)); start = -1; }
  }
  add(raw); return Array.from(out);
}
