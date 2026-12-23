import { escapeHtml } from "./htmlEscape";

const INLINE_RE = /[`[*]/, BOLD_RE = /\*\*([^*]+)\*\*/g, ITALIC_RE = /(^|[^*])\*([^*\n]+)\*/g;
const HEAD_RE = /^(#{1,6})\s+(.*)/, HR_RE = /^\s*(---|\*\*\*|___)\s*$/, QUOTE_RE = /^\s*>\s?/, UL_RE = /^\s*[-*+]\s+/, OL_RE = /^\s*\d+[.)]\s+/;
const formatEm = (raw: string): string => { const e = escapeHtml(raw); return e.includes("*") ? e.replace(BOLD_RE, "<strong>$1</strong>").replace(ITALIC_RE, "$1<em>$2</em>") : e; };

function inline(text: string): string {
  if (!INLINE_RE.test(text)) return escapeHtml(text);
  let out = "", start = 0, i = 0;
  const len = text.length, flush = (end: number) => { if (end > start) out += formatEm(text.slice(start, end)); };
  while (i < len) {
    const c = text.charCodeAt(i);
    if (c === 96) {
      const close = text.indexOf("`", i + 1);
      if (close > i + 1) { flush(i); out += `<code>${escapeHtml(text.slice(i + 1, close))}</code>`; i = start = close + 1; continue; }
    } else if (c === 91) {
      const mid = text.indexOf("](", i + 1), close = mid > i + 1 ? text.indexOf(")", mid + 2) : -1;
      if (close > mid + 2) {
        const label = text.slice(i + 1, mid), url = text.slice(mid + 2, close);
        if (!label.includes("[") && !label.includes("]") && !/[()\s]/.test(url)) {
          flush(i); out += `<a href="${escapeHtml(/^https?:\/\//i.test(url) ? url : "#")}" target="_blank" rel="noreferrer">${formatEm(label)}</a>`; i = start = close + 1; continue;
        }
      }
    }
    i += 1;
  }
  flush(len); return out;
}

export function renderMarkdown(md: string): string {
  const lines = md.split("\n"), out: string[] = [];
  let i = 0, inCode = false, codeBuf: string[] = [], para: string[] = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join("<br/>")}</p>`); para = []; } };
  const flushCode = () => { out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`); codeBuf = []; inCode = false; };
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("```") && /^```\w*/.test(line)) { flushPara(); if (inCode) flushCode(); else inCode = true; i += 1; continue; }
    if (inCode) { codeBuf.push(line); i += 1; continue; }
    let s = 0; while (s < line.length && line.charCodeAt(s) <= 32) s += 1;
    if (s === line.length) { flushPara(); i += 1; continue; }
    const ch = line.charCodeAt(s);
    if (s === 0 && ch === 35) { const h = HEAD_RE.exec(line); if (h) { flushPara(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i += 1; continue; } }
    if ((ch === 45 || ch === 42 || ch === 95) && HR_RE.test(line)) { flushPara(); out.push("<hr/>"); i += 1; continue; }
    if (ch === 62 && QUOTE_RE.test(line)) {
      flushPara(); const b: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) b.push(inline(lines[i++].replace(QUOTE_RE, "")));
      out.push(`<blockquote>${b.join("<br/>")}</blockquote>`); continue;
    }
    const listTag = (ch === 45 || ch === 42 || ch === 43) && UL_RE.test(line) ? ["ul", UL_RE] as const : ch >= 48 && ch <= 57 && OL_RE.test(line) ? ["ol", OL_RE] as const : undefined;
    if (listTag) {
      flushPara(); out.push(`<${listTag[0]}>`);
      while (i < lines.length && listTag[1].test(lines[i])) out.push(`<li>${inline(lines[i++].replace(listTag[1], ""))}</li>`);
      out.push(`</${listTag[0]}>`); continue;
    }
    para.push(line); i += 1;
  }
  flushPara(); if (inCode) flushCode();
  return out.join("\n");
}
