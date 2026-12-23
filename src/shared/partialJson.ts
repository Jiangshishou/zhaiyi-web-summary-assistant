const isWs = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const ESC_MAP: Record<number, string> = { 110: "\n", 114: "\r", 116: "\t", 98: "\b", 102: "\f" };

/** Returns the index immediately after an opening markdown code fence (e.g. ```json), or from if un-fenced. */
export function findFencedJsonBodyStart(src: string, from = 0): number {
  let pos = from;
  while (pos < src.length && isWs(src.charCodeAt(pos))) pos += 1;
  if (pos >= src.length) return from;
  const fence = src.indexOf("```", pos), brace = src.indexOf("{", pos);
  if (fence < 0 || (brace >= 0 && brace < fence)) return from;
  let i = fence + 3;
  while (i < src.length && (src.charCodeAt(i) | 32) >= 97 && (src.charCodeAt(i) | 32) <= 122) i += 1;
  while (i < src.length && isWs(src.charCodeAt(i))) i += 1;
  return i;
}

/** Finds the opening `{` of a JSON object starting from `from`, skipping an optional markdown fence. */
export function findFencedJsonStart(src: string, from = 0): number {
  const body = findFencedJsonBodyStart(src, from);
  return body >= src.length ? -1 : src.indexOf("{", body);
}

/** Decodes one JSON string escape sequence at `backslashIndex`; returns undefined if incomplete. */
export function decodeJsonStringEscapeAt(src: string, backslashIndex: number): { text: string; next: number } | undefined {
  if (backslashIndex + 1 >= src.length) return undefined;
  const nc = src.charCodeAt(backslashIndex + 1);
  if (nc === 117) {
    if (backslashIndex + 6 > src.length) return undefined;
    const hex = src.slice(backslashIndex + 2, backslashIndex + 6);
    if (!/^[0-9a-fA-F]{4}$/.test(hex)) return undefined;
    return { text: String.fromCharCode(parseInt(hex, 16)), next: backslashIndex + 6 };
  }
  return { text: ESC_MAP[nc] ?? src[backslashIndex + 1], next: backslashIndex + 2 };
}

export function extractPartialJsonSource(buffer: string): string {
  const t = buffer.trim(), body = findFencedJsonBodyStart(t, 0);
  return body > 0 ? t.slice(body) : t;
}

export function extractPartialJsonStringValue(buffer: string, key: string): string | undefined {
  const src = extractPartialJsonSource(buffer), quoted = `"${key}"`, len = src.length;
  for (let i = 0, inStr = false, esc = false; i < len; i += 1) {
    const ch = src.charCodeAt(i);
    if (inStr) { if (esc) esc = false; else if (ch === 92) esc = true; else if (ch === 34) inStr = false; continue; }
    if (ch !== 34) continue;
    if (!src.startsWith(quoted, i)) { inStr = true; continue; }
    let j = i + quoted.length; while (j < len && isWs(src.charCodeAt(j))) j += 1;
    if (j >= len || src.charCodeAt(j) !== 58) { i += quoted.length - 1; continue; }
    j += 1; while (j < len && isWs(src.charCodeAt(j))) j += 1;
    if (j >= len || src.charCodeAt(j) !== 34) { i += quoted.length - 1; continue; }
    let out = "";
    for (let p = j + 1; p < len; ) {
      const c = src.charCodeAt(p);
      if (c === 34) return out;
      if (c !== 92) { let e = p + 1; while (e < len && src.charCodeAt(e) !== 34 && src.charCodeAt(e) !== 92) e += 1; out += src.slice(p, e); p = e; continue; }
      const dec = decodeJsonStringEscapeAt(src, p);
      if (!dec) return out;
      out += dec.text; p = dec.next;
    }
    return out;
  }
  return undefined;
}
