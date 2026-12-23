import type { SourceExtractionDiagnostics, SourceExtractionStageFact, SourcePayload } from "../shared/types";
import { buildDocumentMetaIndex, buildSourceMetadata, type DocumentMetaIndex } from "./sourcePayload";
import { fetchGoogleDocsDocumentText } from "./googleDocsDocument";
import { setTrustedInnerHTML } from "./trustedHtml";
import { decodeXmlText } from "../shared/youtubeTranscript";
import { ensurePageExtractor } from "./pageExtractorBridge";

type BoilerplateGroupKey =
  | "script" | "embedded" | "navigation" | "footer" | "sidebar" | "form" | "button"
  | "hidden" | "comment" | "advertising" | "newsletter" | "menu" | "recommendation"
  | "related" | "sharing" | "byline" | "modal";

export interface ReadableExtractionDiagnostics {
  bodyTextLength: number; selectedTextLength: number; selectedRoot: string; candidateCount: number;
  candidates: Array<{ selector: string; root: string; score: number }>;
  removedNodeCounts: Record<BoilerplateGroupKey, number>; mergedBlockCount: number;
  facts?: SourceExtractionStageFact[]; lowConfidence?: boolean; lowConfidenceDetail?: string;
}

const BP_KEYS: BoilerplateGroupKey[] = ["script", "embedded", "navigation", "footer", "sidebar", "form", "button", "hidden", "comment", "advertising", "newsletter", "menu", "recommendation", "related", "sharing"];
const G_BITS: Record<BoilerplateGroupKey, number> = { script: 1, embedded: 2, navigation: 4, footer: 8, sidebar: 16, form: 32, button: 64, hidden: 128, comment: 256, advertising: 512, newsletter: 1024, menu: 2048, recommendation: 4096, related: 8192, sharing: 16384, modal: 0, byline: 0 };
const FL_OPEN = 1, FL_HIDDEN = 2, FL_STYLE = 4, FL_MAIN = 8, FL_MEDIA = 16, FL_IMGPIC = 32, FL_SOCIAL = 64, FL_PRECODE = 128, FL_IND_HEAD = 256, FL_IN_LINK = 512;
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const MEDIA_TAGS = new Set(["pre", "table", "figure", "picture"]);
const IMG_TAGS = new Set(["img", "picture"]);
const PRE_CODE_TAGS = new Set(["pre", "code", "td", "th"]);
const TEXT_PAT_TAGS = new Set(["p", "div", "span", "li", "h1", "h2", "h3"]);
const TEXT_BLK_TAGS = new Set(["div", "section", "article", "main", "aside", "header", "footer", "nav"]);
const SKIP_BODY_TAGS = new Set(["script", "style", "noscript"]);
const WX_NOISE_TAGS = new Set(["script", "style", "noscript", "iframe"]);
const WX_BLK_TAGS = new Set(["div", "section", "article", "blockquote", "ul", "ol", "li", "p", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "table", "tr"]);
const PREF_SELS = ["article", "main", "[role='main']", ".markdown-body", ".docs-content", ".doc-content", ".post-content", ".entry-content", "#content", ".content"];
const PREF_CLS = new Set(["markdown-body", "docs-content", "doc-content", "post-content", "entry-content", "content"]);
const SIB_CLS = new Set(["content", "docs-content", "doc-content", "markdown-body"]);

const NAV_HEAD_RE = /^(?:相关|推荐|热门|最新|最多阅读|猜你喜欢|大家都在看|相关推荐|相关阅读|相关文章|延伸阅读|related|recommended|trending|popular|more articles|you might also like|also read|keep reading|up next|most read|most viewed|latest news)/i;
const NON_CONTENT_CLS_RE = /\b(?:nav|footer|sidebar|widget|breadcrumb|pagination|cookie|banner|toolbar|promo|subscribe|newsletter|recommend|related|trending|popular|share|social)\b/i;
const CONTENT_CLS_RE = /\b(content|article|post|main|entry|story)\b/i;
const DATE_BYLINE_RE = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{4}|\b(?:by|written by)\s+[A-Z]/i;
const SVG_ICON_RE = /(?:^|[\s_-])(?:icon|logo|octicon|sprite|chevron|arrow|caret|badge|spinner|avatar|emoji|crayons-icon)(?:$|[\s_-])/i;
const SVG_SMALL_RE = /(?:^|\s)(?:size-\d+|size-\[\d+px\]|w-[1-9]\b|w-1\d\b|h-[1-9]\b|h-1\d\b|h-\[[1-9]\d?px\]|w-\[[1-9]\d?px\])/;
const BODY_ROOT_RE = /^body(?:[.#]|$)/u;
const HAS_DATE_RE = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{4}-\d{1,2}-\d{1,2}/iu;
const NAV_WORDS = ["advertisement", "all rights reserved", "banner", "cookie", "comments", "copyright", "follow me", "follow us", "footer", "header", "homepage", "login", "menu", "more articles", "more like this", "most read", "nav", "navigation", "newsletter", "popular", "privacy", "recommended", "register", "related", "responses", "share", "sidebar", "sign in", "sign up", "signup", "social", "sponsored", "subscribe", "terms", "trending"];
const NAV_PATS = NAV_WORDS.map((w) => new RegExp(`\\b${w.replace(/\s+/g, "\\s+")}\\b`, "i"));
const NAV_ANY_RE = new RegExp(`\\b(?:${NAV_WORDS.map((w) => w.replace(/\s+/g, "\\s+")).join("|")})\\b`, "i");
const SOCIAL_RE = /linkedin\.com\/(?:in|company)\/|twitter\.com\/(?!intent\b)\w|x\.com\/(?!intent\b)\w|facebook\.com\/(?!share\b)\w|instagram\.com\/\w|threads\.net\/\w|mastodon\.\w/i;
const NON_CONTENT_FEATS = ["advert", "ad-", "ads", "banner", "cookie", "copyright", "footer", "header", "homepage", "menu", "nav", "newsletter", "popular", "privacy", "recommended", "related", "rights", "sidebar", "social", "sponsored", "subscribe", "terms", "trending", "widget"];
const REDDIT_COLLAPSED_RE = /(?:load|view|show)\s+more|more comments|continue this thread|查看更多|加载更多|展开/u;

const TAG_CACHE = new Map<string, string>();
const ltag = (el: Element): string => { const r = el.tagName; let v = TAG_CACHE.get(r); if (v === undefined) TAG_CACHE.set(r, (v = r.toLowerCase())); return v; };
const normWs = (t: string): string => t.replace(/\s+/g, " ").trim();
const normMd = (m: string): string => m.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const isJsWs = (c: number): boolean => c <= 0x20 ? c === 0x20 || (c >= 0x09 && c <= 0x0d) : c >= 0xa0 && (c === 0xa0 || c === 0x3000 || c === 0xfeff || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x1680);
const countNonWs = (t: string): number => { let n = 0; for (let i = 0; i < t.length; i += 1) if (!isJsWs(t.charCodeAt(i))) n += 1; return n; };
const normLen = (t: string): number => { let len = 0, ws = true, pend = false; for (let i = 0; i < t.length; i += 1) { if (isJsWs(t.charCodeAt(i))) { if (!ws) pend = true; ws = true; } else { if (pend) { len += 1; pend = false; } len += 1; ws = false; } } return len; };
const asciiLow = (v: string): string => /[A-Z]/.test(v) ? v.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32)) : v;

function hasClsWord(cls: string, word: string): boolean {
  if (!cls) return false;
  if (cls === word) return true;
  for (let p = cls.indexOf(word); p >= 0; p = cls.indexOf(word, p + 1)) {
    if ((p === 0 || cls.charCodeAt(p - 1) <= 32) && (p + word.length === cls.length || cls.charCodeAt(p + word.length) <= 32)) return true;
  }
  return false;
}

function hasAnyClsWord(cls: string, set: Set<string>): boolean {
  for (let s = 0, len = cls.length; s < len; ) {
    while (s < len && cls.charCodeAt(s) <= 32) s += 1;
    let e = s;
    while (e < len && cls.charCodeAt(e) > 32) e += 1;
    if (e > s && set.has(cls.slice(s, e))) return true;
    s = e + 1;
  }
  return false;
}

interface DomSnap {
  root: Element; elements: Element[]; index: Map<Element, number>;
  parentOf: Int32Array; span: Uint32Array; flags: Uint16Array;
  tag: string[]; cls: string[]; id: string[]; role: string[]; ariaHidden: string[]; ariaLabel: string[];
  pCnt: Uint32Array; liCnt: Uint32Array; hCnt: Uint32Array; imgCnt: Uint32Array; tabCnt: Uint32Array; aCnt: Uint32Array; listCnt: Uint32Array;
  nonWs: Float64Array; textLen: Float64Array; aTextLen: Float64Array; aNormLen: Float64Array;
  alive: Uint8Array; hasDeadDesc: Uint8Array;
  bodyTextLen: number; chartCnt: number; headingTot: number; removedInLink: boolean; hasShadow: boolean; dashSvgTexts: string[];
}

function buildVirtualSnap(root: Element): DomSnap {
  const els: Element[] = [], pList: number[] = [], spList: number[] = [], fList: number[] = [];
  const tags: string[] = [], clss: string[] = [], ids: string[] = [], roles: string[] = [], ah: string[] = [], al: string[] = [];
  const ownNws: number[] = [], ownTl: number[] = [], ownAN: number[] = [], index = new Map<Element, number>();
  let bodyAcc = 0, chartCnt = 0, headingTot = 0, hasShadow = false;

  for (let c = root.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) { const l = normLen(c.nodeValue ?? ""); if (l > 0) bodyAcc += bodyAcc > 0 ? l + 1 : l; }

  const visit = (el: Element, pIdx: number, inPre: boolean, inLnk: boolean, inSkip: boolean): void => {
    const idx = els.length;
    els.push(el); index.set(el, idx); pList.push(pIdx); spList.push(1);
    if (!hasShadow && (el as Element & { shadowRoot?: ShadowRoot }).shadowRoot?.childNodes?.length) hasShadow = true;
    const tag = ltag(el), cls = el.getAttribute("class") ?? "", id = el.getAttribute("id") ?? "", role = el.getAttribute("role") ?? "";
    tags.push(tag); clss.push(cls); ids.push(id); roles.push(role);
    ah.push(el.getAttribute("aria-hidden") ?? ""); al.push(el.getAttribute("aria-label") ?? "");
    const pre = inPre || PRE_CODE_TAGS.has(tag), lnk = inLnk || tag === "a", skip = inSkip || SKIP_BODY_TAGS.has(tag);
    let fl = (el.hasAttribute("open") ? FL_OPEN : 0) | (el.hasAttribute("hidden") ? FL_HIDDEN : 0) | (el.hasAttribute("style") ? FL_STYLE : 0) |
      (tag === "main" || tag === "article" || role === "main" ? FL_MAIN : 0) | (pre ? FL_PRECODE : 0) | (lnk ? FL_IN_LINK : 0);
    if (tag.length === 2 && HEADING_TAGS.has(tag)) {
      headingTot += 1;
      const ht = normWs(el.textContent ?? "").toLowerCase();
      if (ht && NAV_ANY_RE.test(ht)) fl |= FL_IND_HEAD;
    } else if (tag === "canvas") chartCnt += 1;
    else if (tag === "svg" && chartCnt < 2 && isChartSvg(el)) chartCnt += 1;
    else if (tag === "a" && SOCIAL_RE.test(asciiLow(el.getAttribute("href") ?? ""))) fl |= FL_SOCIAL;
    fList.push(fl); ownNws.push(0); ownTl.push(0);
    ownAN.push(tag === "a" ? normLen(el.textContent ?? "") : 0);

    let nws = 0, tl = 0;
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const t = c.nodeValue ?? "";
        if (!t) continue;
        tl += t.length; nws += countNonWs(t);
        if (!skip) { const nl = normLen(t); if (nl > 0) bodyAcc += bodyAcc > 0 ? nl + 1 : nl; }
      } else if (c.nodeType === 1) visit(c as Element, idx, pre, lnk, skip);
    }
    ownNws[idx] = nws; ownTl[idx] = tl; spList[idx] = els.length - idx;
  };
  for (let c = root.firstElementChild; c; c = c.nextElementSibling) visit(c, -1, false, false, false);

  const n = els.length, parentOf = Int32Array.from(pList), span = Uint32Array.from(spList), flags = Uint16Array.from(fList);
  const pCnt = new Uint32Array(n), liCnt = new Uint32Array(n), hCnt = new Uint32Array(n), imgCnt = new Uint32Array(n), tabCnt = new Uint32Array(n), aCnt = new Uint32Array(n), listCnt = new Uint32Array(n);
  const nonWs = Float64Array.from(ownNws), textLen = Float64Array.from(ownTl), aTextLen = new Float64Array(n), aNormLen = Float64Array.from(ownAN);
  const alive = new Uint8Array(n).fill(1), hasDeadDesc = new Uint8Array(n);

  for (let i = 0; i < n; i += 1) {
    const t = tags[i];
    if (t === "p") pCnt[i] = 1; else if (t === "li") liCnt[i] = 1; else if (t === "img") imgCnt[i] = 1;
    else if (t === "table") tabCnt[i] = 1; else if (t === "a") aCnt[i] = 1; else if (t === "ul" || t === "ol") listCnt[i] = 1;
    else if (t.length === 2 && HEADING_TAGS.has(t)) hCnt[i] = 1;
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    if (tags[i] === "a") aTextLen[i] += textLen[i];
    const p = parentOf[i];
    if (p < 0) continue;
    nonWs[p] += nonWs[i]; textLen[p] += textLen[i]; pCnt[p] += pCnt[i]; liCnt[p] += liCnt[i]; hCnt[p] += hCnt[i];
    imgCnt[p] += imgCnt[i]; tabCnt[p] += tabCnt[i]; aCnt[p] += aCnt[i]; listCnt[p] += listCnt[i];
    aTextLen[p] += aTextLen[i]; aNormLen[p] += aNormLen[i];
    flags[p] |= (flags[i] & (FL_MAIN | FL_MEDIA | FL_IMGPIC | FL_SOCIAL | FL_IND_HEAD)) | (MEDIA_TAGS.has(tags[i]) ? FL_MEDIA : 0) | (IMG_TAGS.has(tags[i]) ? FL_IMGPIC : 0);
  }
  return { root, elements: els, index, parentOf, span, flags, tag: tags, cls: clss, id: ids, role: roles, ariaHidden: ah, ariaLabel: al, pCnt, liCnt, hCnt, imgCnt, tabCnt, aCnt, listCnt, nonWs, textLen, aTextLen, aNormLen, alive, hasDeadDesc, bodyTextLen: bodyAcc, chartCnt, headingTot, removedInLink: false, hasShadow, dashSvgTexts: [] };
}

function vRemove(s: DomSnap, i: number): void {
  if (!s.alive[i]) return;
  for (let k = i, end = i + s.span[i]; k < end; k += 1) s.alive[k] = 0;
  if (s.flags[i] & FL_IN_LINK) s.removedInLink = true;
  const dn = s.nonWs[i], dt = s.textLen[i], dp = s.pCnt[i], dl = s.liCnt[i], dh = s.hCnt[i], di = s.imgCnt[i], dtab = s.tabCnt[i], da = s.aCnt[i], dli = s.listCnt[i], dat = s.aTextLen[i], dan = s.aNormLen[i];
  for (let p = s.parentOf[i]; p >= 0; p = s.parentOf[p]) {
    s.hasDeadDesc[p] = 1; s.nonWs[p] = Math.max(0, s.nonWs[p] - dn); s.textLen[p] = Math.max(0, s.textLen[p] - dt);
    s.pCnt[p] = Math.max(0, s.pCnt[p] - dp); s.liCnt[p] = Math.max(0, s.liCnt[p] - dl); s.hCnt[p] = Math.max(0, s.hCnt[p] - dh);
    s.imgCnt[p] = Math.max(0, s.imgCnt[p] - di); s.tabCnt[p] = Math.max(0, s.tabCnt[p] - dtab); s.aCnt[p] = Math.max(0, s.aCnt[p] - da);
    s.listCnt[p] = Math.max(0, s.listCnt[p] - dli); s.aTextLen[p] = Math.max(0, s.aTextLen[p] - dat); s.aNormLen[p] = Math.max(0, s.aNormLen[p] - dan);
  }
}

function bpMask(s: DomSnap, i: number): number {
  const t = s.tag[i], c = s.cls[i], id = s.id[i], r = s.role[i];
  let m = 0;
  if (t === "script" || t === "style" || t === "noscript") m |= 1;
  if (t === "svg" || t === "canvas" || t === "iframe") m |= 2;
  if (t === "nav" || r === "navigation") m |= 4;
  if (t === "footer") m |= 8;
  if (t === "aside" || r === "complementary" || c.includes("sidebar") || id.includes("sidebar")) m |= 16;
  if (t === "form") m |= 32;
  if (t === "button") m |= 64;
  if (s.ariaHidden[i] === "true" || (s.flags[i] & FL_HIDDEN)) m |= 128;
  if (c.includes("comment") || id.includes("comment")) m |= 256;
  if (c.startsWith("ad-") || c.includes(" ad-") || id.startsWith("ad-") || c.includes("advert") || id.includes("advert") || c.includes("sponsor") || id.includes("sponsor")) m |= 512;
  if (c.includes("newsletter") || id.includes("newsletter")) m |= 1024;
  if (c.includes("menu") || id.includes("menu")) m |= 2048;
  if (c.includes("recommend") || id.includes("recommend")) m |= 4096;
  if (c.includes("related") || id.includes("related")) m |= 8192;
  if ((c.includes("share") && (hasClsWord(c, "share") || hasClsWord(c, "share-tools") || hasClsWord(c, "share-buttons") || hasClsWord(c, "social-share") || c.startsWith("share-") || c.includes(" share-"))) ||
    asciiLow(s.ariaLabel[i]).includes("share") || s.ariaLabel[i].includes("\u5206\u4eab")) m |= 16384;
  return m;
}

function readAliveText(el: Element, snap: DomSnap, directOnly = false): string {
  const idx = snap.index.get(el);
  if (idx !== undefined && !snap.alive[idx]) return "";
  if (!directOnly && idx !== undefined && !snap.hasDeadDesc[idx]) return el.textContent ?? "";
  let out = "";
  const walk = (node: Node): void => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) out += c.nodeValue ?? "";
      else if (c.nodeType === 1) {
        const ci = snap.index.get(c as Element);
        if (ci !== undefined && !snap.alive[ci]) continue;
        if (!directOnly && ci !== undefined && !snap.hasDeadDesc[ci]) out += c.textContent ?? "";
        else walk(c);
      }
    }
  };
  walk(el);
  return out;
}

function removeBoilerplateVirtual(snap: DomSnap, head: HTMLHeadElement | null): { counts: Record<BoilerplateGroupKey, number>; isDashboard: boolean } {
  const counts = Object.fromEntries(BP_KEYS.map((k) => [k, 0])) as Record<BoilerplateGroupKey, number>;
  counts.modal = 0;
  if (head?.children.length) {
    const walkH = (el: Element) => {
      for (let c = el.firstElementChild; c; c = c.nextElementSibling) {
        const t = ltag(c);
        if (t === "dialog" && !c.hasAttribute("open")) counts.modal += 1;
        else if (t === "script" || t === "style" || t === "noscript") counts.script += 1;
        else if (t === "svg" || t === "canvas" || t === "iframe") counts.embedded += 1;
        else if (c.hasAttribute("hidden") || c.getAttribute("aria-hidden") === "true") counts.hidden += 1;
        else if (c.hasAttribute("style")) { const st = (c.getAttribute("style") ?? "").toLowerCase().replace(/\s+/g, ""); if (st.includes("display:none") || st.includes("visibility:hidden")) counts.hidden += 1; }
        if (c.firstElementChild) walkH(c);
      }
    };
    walkH(head);
  }
  const n = snap.elements.length, masks = new Uint16Array(n), maskCache = new Map<string, number>();
  let present = 0, hasDialog = false, hasStyle = false, hasHead = false;
  for (let i = 0; i < n; i += 1) {
    const t = snap.tag[i], fl = snap.flags[i];
    if (t === "dialog" && !(fl & FL_OPEN)) hasDialog = true;
    if (fl & FL_STYLE) hasStyle = true;
    if (t.length === 2 && HEADING_TAGS.has(t)) hasHead = true;
    const key = `${t}|${snap.cls[i]}|${snap.id[i]}|${snap.role[i]}|${snap.ariaHidden[i]}|${snap.ariaLabel[i]}|${fl & FL_HIDDEN}`;
    let m = maskCache.get(key);
    if (m === undefined) maskCache.set(key, (m = bpMask(snap, i)));
    masks[i] = m; present |= m;
  }
  const isDashboard = snap.chartCnt >= 2 && snap.headingTot >= 6;
  if (hasDialog) for (let i = 0; i < n; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    if (snap.tag[i] === "dialog" && !(snap.flags[i] & FL_OPEN)) { counts.modal += 1; vRemove(snap, i); i += snap.span[i] - 1; }
  }
  for (const gk of BP_KEYS) {
    const bit = G_BITS[gk];
    if ((present & bit) === 0) continue;
    const batch: number[] = [];
    for (let i = 0; i < n; i += 1) {
      if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
      if ((masks[i] & bit) === 0 || (snap.flags[i] & FL_MAIN)) continue;
      if (gk === "sidebar" && (snap.pCnt[i] >= 2 || snap.hCnt[i] >= 2)) continue;
      if (isDashboard && gk === "embedded" && snap.tag[i] === "svg") {
        const tNodes = snap.elements[i].getElementsByTagName("text");
        if (tNodes.length) {
          const parts: string[] = [];
          for (let k = 0; k < tNodes.length; k += 1) { const p = normWs(tNodes[k].textContent ?? ""); if (p) parts.push(p); }
          if (parts.length) { const j = parts.join(" "); if (!isTextBoilerplate(j)) snap.dashSvgTexts.push(j); batch.push(i); continue; }
        }
      }
      counts[gk] += 1; batch.push(i);
    }
    for (let k = 0; k < batch.length; k += 1) vRemove(snap, batch[k]);
  }
  if (hasStyle) for (let i = 0; i < n; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    if (!(snap.flags[i] & FL_STYLE)) continue;
    const st = (snap.elements[i].getAttribute("style") ?? "").toLowerCase().replace(/\s+/g, "");
    if (st.includes("display:none") || st.includes("visibility:hidden")) { counts.hidden += 1; vRemove(snap, i); i += snap.span[i] - 1; }
  }
  if (hasHead) for (let i = 0; i < n; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    const t = snap.tag[i];
    if (t.length !== 2 || !HEADING_TAGS.has(t)) continue;
    const el = snap.elements[i];
    if (!NAV_HEAD_RE.test(normWs(readAliveText(el, snap)))) continue;
    const lvl = t.charCodeAt(1) - 48;
    vRemove(snap, i);
    for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
      const si = snap.index.get(sib);
      if (si === undefined || !snap.alive[si]) continue;
      const st = snap.tag[si];
      if (st.length === 2 && HEADING_TAGS.has(st) && st.charCodeAt(1) - 48 <= lvl) break;
      vRemove(snap, si);
    }
  }
  let bylines = 0;
  for (let i = 0; i < n; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    if (!snap.nonWs[i] || snap.nonWs[i] > 120 || !TEXT_PAT_TAGS.has(snap.tag[i]) || (snap.flags[i] & (FL_MAIN | FL_IMGPIC)) || snap.imgCnt[i] > 0) continue;
    const text = normWs(readAliveText(snap.elements[i], snap));
    if (text && text.length <= 120 && isTextBoilerplate(text)) { vRemove(snap, i); bylines += 1; i += snap.span[i] - 1; }
  }
  counts.byline = bylines;
  for (let i = 0; i < n; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    if (!TEXT_BLK_TAGS.has(snap.tag[i]) || (snap.flags[i] & (FL_MAIN | FL_PRECODE)) || isLikelyContent(snap, i)) continue;
    if (scoreTextBlock(snap, i) < 0) { vRemove(snap, i); i += snap.span[i] - 1; }
  }
  return { counts, isDashboard };
}

function isLikelyContent(s: DomSnap, i: number): boolean {
  const r = s.role[i].toLowerCase(), t = s.tag[i];
  if (r === "main" || r === "contentinfo" || r === "article" || t === "main" || t === "article" || CONTENT_CLS_RE.test(s.cls[i]) || CONTENT_CLS_RE.test(s.id[i]) || (s.flags[i] & FL_MEDIA)) return true;
  const ch = s.nonWs[i], pa = s.pCnt[i] + s.liCnt[i];
  if ((s.flags[i] & FL_IND_HEAD) && !(ch > 50 && pa > 1)) return false;
  return (ch > 50 && pa > 1) || ch > 100 || (ch > 30 && pa > 0);
}

function scoreTextBlock(s: DomSnap, i: number): number {
  const ch = s.nonWs[i];
  if (ch < 3) return 0;
  let score = 0;
  const text = normWs(readAliveText(s.elements[i], s));
  for (let k = 0; k < text.length; k += 1) if (text.charCodeAt(k) === 44) score += 1;
  if (NAV_ANY_RE.test(text)) { const l = text.toLowerCase(); for (let k = 0; k < NAV_PATS.length; k += 1) if (NAV_PATS[k].test(l)) score -= 10; }
  const links = s.aCnt[i], lists = s.listCnt[i];
  if (links / Math.max(ch, 1) > 0.5) score -= 15;
  if (links > 1 && ch < 80 && s.aTextLen[i] / (text.length || 1) > 0.8) score -= 15;
  if (lists > 0 && links > 3 * lists) score -= 10;
  if (ch < 80 && (s.flags[i] & FL_SOCIAL)) score -= 15;
  const cls = s.cls[i].toLowerCase(), id = s.id[i].toLowerCase();
  if (cls || id) for (let k = 0; k < NON_CONTENT_FEATS.length; k += 1) if (cls.includes(NON_CONTENT_FEATS[k]) || id.includes(NON_CONTENT_FEATS[k])) score -= 8;
  return score;
}

function isTextBoilerplate(t: string): boolean {
  if (/^\d{1,6}\s+(?:Likes?|Comments?|Shares?|Retweets?|Reposts?|Restacks?|赞|评论|分享|人已读)$/iu.test(t)) return true;
  if (/^(?:Leave a (?:comment|reply)|Comments?|pinned|Loading\.\.\.|Share this|Follow us)$/iu.test(t)) return true;
  if (/(?:subscribe|sign[- ]?up|get (?:the )?(?:latest|updates)|不要错过|订阅)[\s\S]{0,40}(?:newsletter|email|简报|资讯)/iu.test(t) || /订阅[\s\S]{0,40}(?:电子报|推送|周刊)/u.test(t)) return true;
  if (t.length <= 80 && /^(?:posted\s+)?by\s+(?!\d{4})\S/iu.test(t)) return true;
  if (HAS_DATE_RE.test(t)) {
    const res = t.replace(HAS_DATE_RE, " ")
      .replace(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/giu, " ")
      .replace(/\b\d+(?:st|nd|rd|th)?\b|\b\d+\s*min(?:ute)?s?\b|\bread(?:ing)?\s*time\b|\bmin(?:ute)?s?\b|\bread\b/giu, " ")
      .replace(/[|·•–—\-,:.\s]+/g, "");
    if (res.length < 8) return true;
  }
  return false;
}

const isReadableCls = (cls: string): boolean => Boolean(cls) && cls.split(/\s+/).some((c) => c === "content" || /^(post|entry|article|doc|docs|markdown|readable)[-_](content|body)$/iu.test(c) || /^(content|body)[-_](post|entry|article|doc|docs|markdown|readable)$/iu.test(c));

function isSmallCard(el: Element, snap: DomSnap): boolean {
  const idx = snap.index.get(el);
  if (idx !== undefined && snap.hCnt[idx] === 0) return false;
  const hs = el.querySelectorAll("h1,h2,h3,h4,h5,h6");
  if (!hs.length) return false;
  let hLen = 0;
  for (let i = 0; i < hs.length; i += 1) { const hi = snap.index.get(hs[i]); if (hi === undefined || snap.alive[hi]) hLen += normWs(readAliveText(hs[i], snap)).length; }
  return normWs(readAliveText(el, snap)).length - hLen <= 80;
}

function isCardGrid(cand: Element, snap: DomSnap): boolean {
  const parent = cand.parentElement;
  if (!parent) return false;
  const sibs: Element[] = [];
  for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
    const ci = snap.index.get(c);
    if ((ci === undefined || snap.alive[ci]) && c.tagName === cand.tagName) sibs.push(c);
  }
  if (sibs.length < 4 || !isSmallCard(cand, snap)) return false;
  let small = 0;
  for (let i = 0; i < sibs.length; i += 1) if (isSmallCard(sibs[i], snap)) small += 1;
  return small >= Math.ceil(sibs.length / 2);
}

function scoreEl(el: Element, cache: Map<Element, number>, snap: DomSnap, pruneMin = 0): number {
  const hit = cache.get(el);
  if (hit !== undefined) return hit;
  const idx = snap.index.get(el);
  if (idx !== undefined) {
    const nws = snap.nonWs[idx];
    if (!nws || (pruneMin > 0 && Math.min(snap.textLen[idx], nws * 2) * 1.3 <= pruneMin)) { cache.set(el, 0); return 0; }
  }
  const text = normWs(readAliveText(el, snap));
  if (!text) { cache.set(el, 0); return 0; }
  let linkLen = 0;
  if (idx !== undefined && !snap.removedInLink) {
    if (snap.aCnt[idx] > 0) linkLen = snap.tag[idx] === "a" ? Math.max(0, snap.aNormLen[idx] - text.length) : snap.aNormLen[idx];
  } else {
    const ls = el.getElementsByTagName("a");
    for (let i = 0; i < ls.length; i += 1) { const li = snap.index.get(ls[i]); if (li === undefined || snap.alive[li]) linkLen += normLen(readAliveText(ls[i], snap)); }
  }
  let sc = text.length * (1 - Math.min(linkLen / text.length, 0.9));
  const cls = idx !== undefined ? snap.cls[idx] : (el.getAttribute("class") ?? "");
  if (cls && NON_CONTENT_CLS_RE.test(cls)) sc *= 0.1;
  if (cls && CONTENT_CLS_RE.test(cls)) sc *= 1.15;
  const pC = idx !== undefined ? snap.pCnt[idx] - (snap.tag[idx] === "p" ? 1 : 0) : el.getElementsByTagName("p").length;
  if (pC > 0) sc += text.length * 0.05;
  if (DATE_BYLINE_RE.test(text)) sc += text.length * 0.1;
  const iC = idx !== undefined ? snap.imgCnt[idx] - (snap.tag[idx] === "img" ? 1 : 0) : el.getElementsByTagName("img").length;
  if (iC > 0) sc -= Math.min(iC, 6) * text.length * 0.04;
  const tC = idx !== undefined ? snap.tabCnt[idx] - (snap.tag[idx] === "table" ? 1 : 0) : el.getElementsByTagName("table").length;
  if (tC > 0) sc -= tC * text.length * 0.03;
  cache.set(el, sc);
  return sc;
}

function selectReadable(snap: DomSnap): { root: Element; blocks: Element[]; candidates: Array<{ selector: string; root: string; score: number }>; mergedBlockCount: number } {
  const root = snap.root, cache = new Map<Element, number>(), candidates: Array<{ selector: string; root: string; score: number }> = [];
  const sibSeeds: Element[] = [], buckets: Element[][] = PREF_SELS.map(() => []), fallbacks: Element[] = [];
  const classify = (el: Element, t: string, c: string, id: string, r: string) => {
    if (t === "main" || r === "main" || id === "content" || (c && hasAnyClsWord(c, SIB_CLS))) sibSeeds.push(el);
    if (t === "article") buckets[0].push(el);
    if (t === "main") buckets[1].push(el);
    if (r === "main") buckets[2].push(el);
    if (id === "content") buckets[8].push(el);
    if (c && hasAnyClsWord(c, PREF_CLS)) {
      if (hasClsWord(c, "markdown-body")) buckets[3].push(el);
      if (hasClsWord(c, "docs-content")) buckets[4].push(el);
      if (hasClsWord(c, "doc-content")) buckets[5].push(el);
      if (hasClsWord(c, "post-content")) buckets[6].push(el);
      if (hasClsWord(c, "entry-content")) buckets[7].push(el);
      if (hasClsWord(c, "content")) buckets[9].push(el);
    }
  };
  classify(root, ltag(root), root.getAttribute("class") ?? "", root.getAttribute("id") ?? "", root.getAttribute("role") ?? "");
  for (let i = 0; i < snap.elements.length; i += 1) {
    if (!snap.alive[i]) { i += snap.span[i] - 1; continue; }
    classify(snap.elements[i], snap.tag[i], snap.cls[i], snap.id[i], snap.role[i]);
    if (snap.tag[i] === "div" || snap.tag[i] === "section") fallbacks.push(snap.elements[i]);
  }
  const seen = new Set<Element>();
  for (let idx = 0; idx < sibSeeds.length; idx += 1) {
    const container = sibSeeds[idx];
    if (seen.has(container)) continue;
    seen.add(container);
    const scored: Array<{ el: Element; sc: number }> = [];
    for (let ch = container.firstElementChild; ch; ch = ch.nextElementSibling) {
      const ci = snap.index.get(ch);
      if (ci !== undefined && !snap.alive[ci]) continue;
      const t = ci !== undefined ? snap.tag[ci] : ltag(ch), c = ci !== undefined ? snap.cls[ci] : (ch.getAttribute("class") ?? ""), r = ci !== undefined ? snap.role[ci] : (ch.getAttribute("role") ?? "");
      if (ch.firstElementChild && (t === "main" || t === "article" || t === "section" || t === "div" || r === "main" || isReadableCls(c) || ch.id === "content")) sibSeeds.push(ch);
      const isCode = Boolean(c) && (hasClsWord(c, "snippet-clipboard-content") || hasClsWord(c, "highlight") || (hasClsWord(c, "notranslate") && hasClsWord(c, "overflow-auto"))) && Boolean(ch.querySelector("pre, code"));
      if (!isCode && (t === "article" || t === "section" || r === "article" || isReadableCls(c))) {
        const sc = scoreEl(ch, cache, snap);
        if (sc > 50) { scored.push({ el: ch, sc }); candidates.push({ selector: "readable-sibling", root: describeEl(ch), score: Math.round(sc) }); }
      }
    }
    if (scored.length >= 2) {
      candidates.push({ selector: "readable-container", root: describeEl(container), score: Math.round(scoreEl(container, cache, snap)) });
      return { root: container, blocks: scored.map((e) => e.el), candidates, mergedBlockCount: scored.length };
    }
  }
  // Use directOnly=true to compute bodyText without triggering element.textContent getters on candidates!
  const bodyText = normLen(readAliveText(root, snap, true));
  const pick = (list: Element[], minSc: number, sel: string, prune = 0): Element | undefined => {
    let best: { el: Element; sc: number } | undefined;
    for (const el of list) {
      const sc = scoreEl(el, cache, snap, prune);
      if (prune > 0 && sc === 0) continue;
      candidates.push({ selector: sel, root: describeEl(el), score: Math.round(sc) });
      if (sc > minSc && (!best || sc > best.sc)) best = { el, sc };
    }
    return best?.el;
  };
  for (let s = 0; s < PREF_SELS.length; s += 1) {
    const list = buckets[s];
    if (!list.length) continue;
    const sel = PREF_SELS[s], best = pick(list, 80, sel, 0);
    if (!best) {
      if (s <= 2 && list[0] && !isCardGrid(list[0], snap) && (bodyText <= 1000 || normLen(readAliveText(list[0], snap, true)) >= bodyText * 0.1)) {
        candidates.push({ selector: sel, root: describeEl(list[0]), score: Math.round(scoreEl(list[0], cache, snap)) });
        return { root: list[0], blocks: [list[0]], candidates, mergedBlockCount: 1 };
      }
      continue;
    }
    if (isCardGrid(best, snap)) continue;
    if (bodyText > 1000 && normLen(readAliveText(best, snap, true)) < bodyText * 0.02) continue;
    return { root: best, blocks: [best], candidates, mergedBlockCount: 1 };
  }
  const chosen = pick(fallbacks, 80, "section, div", 80) ?? root;
  return { root: chosen, blocks: [chosen], candidates, mergedBlockCount: 1 };
}

export const extractReadableDocument = async (doc: Document, url: string): Promise<SourcePayload> => (await extractWithDiagAsync(doc, url)).payload;
export const diagnoseReadableDocument = (doc: Document, url: string): ReadableExtractionDiagnostics => extractWithDiagSync(doc, url).diagnostics;

export function isDashboardDocument(doc: Document): boolean {
  const root = doc.body ?? doc.documentElement;
  if (!root) return false;
  let charts = root.getElementsByTagName("canvas").length;
  if (charts < 2) { const svgs = root.getElementsByTagName("svg"); for (let i = 0; i < svgs.length && charts < 2; i += 1) if (isChartSvg(svgs[i])) charts += 1; }
  if (charts < 2) return false;
  let h = 0;
  for (const t of HEADING_TAGS) if ((h += root.getElementsByTagName(t).length) >= 6) return true;
  return false;
}

function isChartSvg(svg: Element): boolean {
  if (svg.getAttribute("aria-hidden") === "true" || svg.closest("button, a, nav, header, footer")) return false;
  const cls = svg.getAttribute("class") ?? "";
  if (cls && SVG_ICON_RE.test(cls)) return false;
  const px = (raw: string | null) => { if (!raw) return undefined; const t = raw.trim().toLowerCase(); if (!t || t.endsWith("%")) return undefined; const v = parseFloat(t); return Number.isFinite(v) ? (t.endsWith("em") || t.endsWith("rem") ? v * 16 : v) : undefined; };
  const w = px(svg.getAttribute("width")), h = px(svg.getAttribute("height"));
  if ((w !== undefined && w > 0 && w < 120) || (h !== undefined && h > 0 && h < 120)) return false;
  if (svg.getElementsByTagName("text").length > 0 || (w !== undefined && h !== undefined && w >= 120 && h >= 120)) return true;
  if (!svg.children.length) return !(cls && SVG_SMALL_RE.test(cls));
  const vb = svg.getAttribute("viewBox");
  if (vb && (!cls || !SVG_SMALL_RE.test(cls))) { const p = vb.trim().split(/[\s,]+/); if (p.length === 4 && Number(p[2]) >= 120 && Number(p[3]) >= 120) return true; }
  return false;
}

async function extractWithDiagAsync(doc: Document, url: string): Promise<{ payload: SourcePayload; diagnostics: ReadableExtractionDiagnostics }> {
  const gdocs = await fetchGoogleDocsDocumentText(url, doc.title ?? "");
  if (gdocs) {
    const p: SourcePayload = { url, title: gdocs.title, ...buildSourceMetadata(doc, url), sourceKind: "page-readable", text: gdocs.text, sourceMarkdown: gdocs.text, sourceText: gdocs.text, capturedAt: Date.now() };
    const d = platformDiag(doc, p, "google-docs", [{ label: "页面类型", value: "google-docs" }, { label: "获取方式", value: "导出接口 export?format=txt" }]);
    return { payload: { ...p, extractionDiagnostics: buildSourceDiag(d) }, diagnostics: d };
  }
  const res = extractWithDiagSync(doc, url);
  try {
    const extractor = await ensurePageExtractor();
    if (extractor) {
      const removedSummary = Object.entries(res.diagnostics.removedNodeCounts)
        .filter(([, c]) => c > 0)
        .map(([k, c]) => `${k}:${c}`)
        .join(", ");
      const lowConfidence = Boolean(
        res.diagnostics.lowConfidence ??
        (BODY_ROOT_RE.test(res.diagnostics.selectedRoot) && res.diagnostics.bodyTextLength >= 1000 && res.diagnostics.selectedTextLength < res.diagnostics.bodyTextLength * 0.05)
      );
      const enhanced = extractor.extract(doc, url, {
        baseline: {
          payload: res.payload,
          selectedRoot: res.diagnostics.selectedRoot,
          bodyTextLength: res.diagnostics.bodyTextLength,
          candidateCount: res.diagnostics.candidateCount,
          mergedBlockCount: res.diagnostics.mergedBlockCount,
          isDashboard: res.isDashboard,
          dashboardSvgTexts: res.dashboardSvgTexts,
          ...(removedSummary ? { removedSummary } : {}),
          lowConfidence
        }
      });
      return { payload: enhanced, diagnostics: res.diagnostics };
    }
  } catch (error) {
    console.warn("[YouMind] extract: page-extractor failed, falling back to baseline", error instanceof Error ? error.message : String(error));
  }
  return res;
}

function extractWithDiagSync(doc: Document, url: string): { payload: SourcePayload; diagnostics: ReadableExtractionDiagnostics; isDashboard: boolean; dashboardSvgTexts: string[] } {
  let pageUrl: URL;
  try { pageUrl = new URL(url || doc.URL || "https://example.com"); } catch { pageUrl = new URL("https://example.com"); }
  const metaIndex = buildDocumentMetaIndex(doc);
  const plat = extractPlatform(doc, pageUrl, metaIndex);
  if (plat) {
    const p: SourcePayload = { url, title: plat.title, ...buildSourceMetadata(doc, url, metaIndex), sourceKind: "page-readable", text: plat.text, sourceMarkdown: plat.text, sourceText: mdToPlain(plat.text), capturedAt: Date.now() };
    const d = platformDiag(doc, p, plat.root, plat.facts);
    return { payload: { ...p, extractionDiagnostics: buildSourceDiag(d) }, diagnostics: d, isDashboard: false, dashboardSvgTexts: [] };
  }
  const liveRoot = doc.body ?? doc.documentElement;
  let snap = buildVirtualSnap(liveRoot);
  if (snap.hasShadow) {
    const cloned = liveRoot.cloneNode(true) as Element;
    flattenShadows(liveRoot, cloned, doc);
    snap = buildVirtualSnap(cloned);
  }
  const { counts, isDashboard } = removeBoilerplateVirtual(snap, doc.body ? doc.head : null);
  const sel = selectReadable(snap);
  const parts = sel.blocks.map((b) => nodeToMd(b, snap));
  if (isDashboard && snap.dashSvgTexts.length) parts.push(...snap.dashSvgTexts);
  const text = normMd(parts.join("\n\n"));
  const title = sel.mergedBlockCount > 1 ? normWs(doc.title ?? "") || findTitle(sel.root, doc, pageUrl, metaIndex, snap) : findTitle(sel.root, doc, pageUrl, metaIndex, snap);
  const domW = countNonWs(text), schema = extractSchemaOrg(doc, Math.max(Math.floor(domW * 1.5), 9)), schW = schema ? countNonWs(schema.text) : 0;
  const useSch = schW > domW * 1.5 && schW >= 10, effText = useSch ? schema!.text : text, effTitle = useSch && schema!.title ? schema!.title : title;
  const payloadText = effText || normWs(readAliveText(sel.root, snap)), srcMd = effText || payloadText;
  const payload: SourcePayload = { url, title: effTitle, ...buildSourceMetadata(doc, url, metaIndex), sourceKind: "page-readable", text: payloadText, sourceMarkdown: srcMd, sourceText: mdToPlain(srcMd), capturedAt: Date.now() };
  const diag: ReadableExtractionDiagnostics = { bodyTextLength: snap.bodyTextLen, selectedTextLength: normLen(payloadText), selectedRoot: describeEl(sel.root), candidateCount: sel.candidates.length, candidates: sel.candidates, removedNodeCounts: counts, mergedBlockCount: sel.mergedBlockCount, ...(useSch ? { facts: [{ label: "正文来源", value: "schema.org (JSON-LD)" }] } : {}) };
  return { payload: { ...payload, extractionDiagnostics: buildSourceDiag(diag) }, diagnostics: diag, isDashboard, dashboardSvgTexts: snap.dashSvgTexts.slice() };
}

function buildSourceDiag(d: ReadableExtractionDiagnostics): SourceExtractionDiagnostics {
  const low = d.lowConfidence ?? (BODY_ROOT_RE.test(d.selectedRoot) && d.bodyTextLength >= 1000 && d.selectedTextLength < d.bodyTextLength * 0.05);
  const removed = Object.entries(d.removedNodeCounts).filter(([, c]) => c > 0).map(([k, c]) => `${k}:${c}`).join(", ");
  return {
    lowConfidence: low,
    stages: [
      { id: "readable", status: low ? "warning" : "success", label: "正文抽取", detail: low ? d.lowConfidenceDetail ?? "正文选择置信度偏低，可展开检查来源。" : "已抽取清洗后的正文。", facts: [{ label: "选中区域", value: d.selectedRoot }, { label: "正文长度", value: String(d.selectedTextLength) }, { label: "页面文本", value: String(d.bodyTextLength) }, { label: "候选数", value: String(d.candidateCount) }, { label: "合并块数", value: String(d.mergedBlockCount) }, ...(d.facts ?? []), ...(removed ? [{ label: "清理节点", value: removed }] : [])] },
      { id: "truncation", status: "success", label: "截断", detail: "正文抽取阶段未截断来源文本。" }
    ]
  };
}

// ---- Platform Extractors ----
type PlatRes = { root: string; title: string; text: string; facts: SourceExtractionStageFact[] };
const isXHost = (h: string) => h === "x.com" || h.endsWith(".x.com") || h === "twitter.com" || h.endsWith(".twitter.com");
const isXChrome = (t: string) => /^(x|twitter|文章|post|posts|home|timeline|notifications|messages)$/iu.test(t);

function extractPlatform(doc: Document, url: URL, meta: DocumentMetaIndex): PlatRes | undefined {
  const h = url.hostname;
  if (h === "github.com" || h.endsWith(".github.com")) return extractGitHub(doc, url);
  if (h === "reddit.com" || h.endsWith(".reddit.com")) return extractReddit(doc, url);
  if (/\/t\//.test(url.pathname) && Boolean(doc.querySelector("#topic-title, .topic-post .cooked, article[id^='post_'] .cooked")) && (h === "linux.do" || h.endsWith(".linux.do") || meta.hasDiscourseGenerator || Boolean(doc.querySelector("#reply-control, .topic-status-info")))) return extractDiscourse(doc, url);
  if (isXHost(h) && url.pathname.includes("/status/")) return extractXThread(doc, url, meta);
  if ((h === "steamcommunity.com" || h.endsWith(".steamcommunity.com")) && /^\/sharedfiles\/filedetails\//i.test(url.pathname)) {
    const d = doc.querySelector("#highlightContent, .workshopItemDescription"), md = d ? normMd(nodeToMd(d)) : "";
    if (!d || !md) return undefined;
    const title = normWs(doc.querySelector(".workshopItemTitle")?.textContent ?? "") || normWs(doc.title ?? "") || h;
    return { root: "steam-workshop", title, text: normMd(`# ${title}\n\n${md}`), facts: [{ label: "页面类型", value: "steam-workshop" }, { label: "已选描述区", value: describeEl(d) }] };
  }
  if ((h === "mp.weixin.qq.com" || h.endsWith(".mp.weixin.qq.com")) && /^\/s(?:\/|$)/i.test(url.pathname)) return extractWeChat(doc, url, meta);
  return undefined;
}

function extractGitHub(doc: Document, url: URL): PlatRes | undefined {
  const p = url.pathname;
  const sub = /\/issues\/\d+(?:\/|$)/i.test(p) ? "github-issue" : /\/pull\/\d+(?:\/|$)/i.test(p) ? "github-pr" : /\/discussions\/\d+(?:\/|$)/i.test(p) ? "github-discussion" : /\/wiki(?:\/|$)/i.test(p) ? "github-wiki" : /\/releases(?:\/tag\/|\/|$)/i.test(p) ? "github-release" : /\/blob\//i.test(p) ? "github-blob" : doc.querySelector("article.markdown-body, .markdown-body.entry-content") ? "github-readme" : "github-markdown";
  const all = Array.from(doc.querySelectorAll(".markdown-body")).filter((b) => !b.closest("template,[hidden],[aria-hidden='true']") && normWs(b.textContent ?? "").length > 0);
  if (!all.length) return undefined;
  const sel = sub === "github-wiki" ? "#wiki-body .markdown-body, .wiki-body .markdown-body" : sub === "github-release" ? ".release-entry .markdown-body, [data-testid='release-body'], .markdown-body" : sub === "github-readme" || sub === "github-blob" ? "article.markdown-body, .markdown-body.entry-content, .Box-body .markdown-body" : ".js-discussion .markdown-body, #discussion_bucket .markdown-body, .discussion-thread .markdown-body, .timeline-comment .markdown-body, .review-comment .markdown-body, .markdown-body";
  const subB = Array.from(doc.querySelectorAll(sel)).filter((b) => all.includes(b));
  const picked = (subB.length ? subB : all).filter((b) => b.closest(".timeline-comment,.review-comment,.discussion-comment") || !b.closest(".file,.js-file,.blob-wrapper,.blob-code,.js-diff-progressive-container,[data-testid='diff-file']"));
  if (!picked.length) return undefined;
  const first = picked[0], h1 = normWs(first.querySelector("h1")?.textContent ?? ""), hd = normWs(first.querySelector("h1, h2")?.textContent ?? ""), rawT = normWs(doc.title ?? "");
  const cleanRepo = (v: string) => normWs(v).replace(/\s*\/\s*/gu, "/").split("/").filter(Boolean).at(-1) ?? "";
  const repoM = rawT.match(/^GitHub\s+-\s+[^/]+\/([^:]+)(?::\s+.*)?$/iu);
  const docT = repoM?.[1] ? cleanRepo(repoM[1]) : rawT.replace(/\s+\u00b7\s+.*$/u, "").replace(/\s+\|\s+GitHub$/iu, "");
  const qFirst = (sels: string[]) => { for (const q of sels) { const t = normWs(doc.querySelector(q)?.textContent ?? ""); if (t) return t; } return ""; };
  const segs = p.split("/").map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).filter(Boolean);
  let title = "";
  if (sub === "github-readme") {
    const r = qFirst(["[data-testid='repository-container-header'] strong[itemprop='name'] a", "[data-testid='repository-container-header'] strong a", "#repository-container-header strong[itemprop='name'] a", "#repository-container-header strong a", "strong[itemprop='name'] a"]);
    title = (r ? cleanRepo(r) : "") || (!h1 && segs.length >= 2 ? cleanRepo(segs[1]) : "") || h1 || docT || hd;
  } else if (sub === "github-blob") {
    const b = qFirst(["[aria-label='Breadcrumbs'] [aria-current='page']", "[data-testid='breadcrumbs'] [aria-current='page']", ".file-navigation .final-path", ".final-path"]);
    const bi = segs.findIndex((s) => s.toLowerCase() === "blob");
    title = b || (bi >= 0 && segs.length > bi + 2 ? normWs(segs.at(-1) ?? "") : "") || docT || h1 || hd;
  } else {
    const hEl = doc.querySelector("bdi.js-issue-title, .js-issue-title, [data-testid='issue-title'], [data-testid='pull-request-title'], h1 bdi, h1");
    title = (hEl && !first.contains(hEl) ? normWs(hEl.textContent ?? "") : "") || docT || hd;
  }
  title ||= url.hostname;
  const blocks = picked.map((b, i) => { const md = normMd(nodeToMd(b)); return !md ? "" : picked.length === 1 ? md : `## ${i === 0 ? "正文" : `评论 #${i}`}\n\n${md}`; }).filter(Boolean);
  if (!blocks.length) return undefined;
  return { root: "github", title, text: normMd(picked.length === 1 && /^#{1,6}\s+\S/u.test(blocks[0]) ? blocks[0] : [`# ${title}`, ...blocks].join("\n\n")), facts: [{ label: "页面类型", value: sub }, { label: "已加载 Markdown", value: String(all.length) }, { label: "已选 Markdown", value: String(picked.length) }] };
}

function extractReddit(doc: Document, url: URL): PlatRes | undefined {
  const postNodes = Array.from(doc.querySelectorAll("shreddit-post")), commentNodes = Array.from(doc.querySelectorAll("shreddit-comment"));
  const readPT = (p: Element) => normWs(p.getAttribute("post-title") || p.querySelector("[slot='title']")?.textContent || Array.from(p.querySelectorAll("h1, h2")).find((n) => !n.closest("[slot='text-body'], [slot='body'], [slot='comment'], shreddit-post-text-body, .md, .usertext-body"))?.textContent || "");
  const posts = postNodes.map((p, i) => {
    const pt = readPT(p), bEl = p.querySelector("[slot='text-body']"), body = bEl ? normMd(nodeToMd(bEl)) : "";
    if (!pt && !body) return "";
    const a = normWs(p.getAttribute("author") || p.querySelector("[slot='authorName']")?.textContent || "");
    const meta = [a ? `作者：${a.startsWith("u/") ? a : `u/${a}`}` : "", p.getAttribute("score") ? `分数：${normWs(p.getAttribute("score")!)}` : "", p.getAttribute("comment-count") ? `评论：${normWs(p.getAttribute("comment-count")!)}` : "", p.querySelector("[slot='post-flair']")?.textContent ? `标签：${normWs(p.querySelector("[slot='post-flair']")!.textContent!)}` : "", (p.getAttribute("content-href") || p.getAttribute("permalink")) ? `链接：${normWs(p.getAttribute("content-href") || p.getAttribute("permalink") || "")}` : ""].filter(Boolean);
    return [`## ${pt || `Post ${i + 1}`}`, ...(meta.length ? [meta.join(" · ")] : []), ...(body ? ["", body] : [])].join("\n");
  }).filter(Boolean);
  const comments = commentNodes.map((c, i) => {
    const bEl = c.querySelector("[slot='comment'], [slot='body'], [slot='text-body'], .md, .usertext-body");
    if (!bEl) return "";
    const clone = bEl.cloneNode(true) as Element; clone.querySelectorAll("shreddit-comment").forEach((n) => n.remove());
    const body = normMd(nodeToMd(clone));
    if (!body) return "";
    const a = normWs(c.getAttribute("author") || c.querySelector("[slot='authorName'], [slot='author']")?.textContent || "");
    const sc = normWs(c.getAttribute("score") || c.querySelector("[slot='score']")?.textContent || ""), lnk = normWs(c.getAttribute("permalink") || c.getAttribute("content-href") || "");
    const head = a ? `### #${i + 1} ${a.startsWith("u/") ? a : `u/${a}`}` : `### #${i + 1}`, meta = [sc ? `分数：${sc}` : "", lnk ? `链接：${lnk}` : ""].filter(Boolean).join(" · ");
    return [head, meta, "", body].filter((l, idx) => idx === 2 || l).join("\n");
  }).filter(Boolean);
  if (!posts.length && !comments.length) return undefined;
  const scopes = doc.querySelectorAll("shreddit-comment-tree, shreddit-more-comments, main");
  let collapsed = 0;
  if (scopes.length) {
    const seen = new Set<Element>();
    for (const sc of Array.from(scopes)) {
      if (sc.matches("shreddit-comment-tree, shreddit-more-comments") && !seen.has(sc)) { seen.add(sc); if (REDDIT_COLLAPSED_RE.test(normWs(sc.textContent ?? ""))) collapsed += 1; }
      for (const n of Array.from(sc.querySelectorAll("button, a, shreddit-more-comments"))) if (!seen.has(n)) { seen.add(n); if (REDDIT_COLLAPSED_RE.test(normWs(n.textContent ?? ""))) collapsed += 1; }
    }
  } else collapsed = Array.from(doc.querySelectorAll("button,a,shreddit-comment-tree,shreddit-more-comments")).filter((n) => REDDIT_COLLAPSED_RE.test(normWs(n.textContent ?? ""))).length;
  const isPost = /^\/r\/[^/]+\/comments\/[^/]+/i.test(url.pathname), pt = postNodes[0] ? readPT(postNodes[0]) : "", dt = normWs(doc.title ?? "");
  const subM = url.pathname.match(/^\/r\/([^/]+)/i)?.[1], sub = postNodes[0]?.getAttribute("subreddit-prefixed-name") || (subM ? `r/${decodeURIComponent(subM)}` : "");
  const title = (isPost && (pt || dt)) || sub || dt || url.hostname;
  return { root: "reddit", title, text: normMd([`# ${title}`, ...posts, ...(comments.length ? ["## 评论", ...comments] : [])].join("\n\n")), facts: [{ label: "页面类型", value: "reddit" }, { label: "已加载帖子", value: String(postNodes.length) }, { label: "已选帖子", value: String(posts.length) }, { label: "已加载评论", value: String(commentNodes.length) }, { label: "已选评论", value: String(comments.length) }, ...(collapsed ? [{ label: "折叠入口", value: String(collapsed) }] : [])] };
}

function extractDiscourse(doc: Document, url: URL): PlatRes | undefined {
  const art = doc.querySelectorAll("article[id^='post_']"), nodes = art.length ? art : doc.querySelectorAll(".topic-post");
  const posts = Array.from(nodes).map((p, i) => {
    const cooked = p.querySelector(".cooked"), body = cooked ? normMd(nodeToMd(cooked)) : "";
    if (!body) return "";
    const a = normWs(p.querySelector("[data-user-card], .topic-meta-data .names .first, .names .first")?.textContent ?? "");
    const id = p.closest("article[id^='post_']")?.id.replace(/^post_/, "") || String(i + 1);
    return `${a ? `## #${id} ${a}` : `## #${id}`}\n\n${body}`;
  }).filter(Boolean);
  if (!posts.length) return undefined;
  let title = normWs(doc.querySelector("#topic-title h1 a, #topic-title h1")?.textContent ?? "") || normWs(Array.from(doc.querySelectorAll("h1 .fancy-title, h1")).find((n) => !n.closest(".cooked,.topic-post,article[id^='post_']"))?.textContent ?? "");
  if (!title) {
    const norm = normWs(doc.title ?? ""), parts = norm.split(/\s+-\s+/u).map(normWs).filter(Boolean), hn = url.hostname.replace(/^www\./iu, "").toLocaleLowerCase(), hl = hn.split(".")[0]?.replace(/[-_]+/gu, " ") ?? "", sn = (parts.at(-1) ?? "").toLocaleLowerCase();
    title = parts.length >= 2 && (sn === hn || sn === hl || (hn === "linux.do" && sn === "linux do")) ? (parts.length > 2 ? parts.slice(0, -2).join(" - ") : parts[0] ?? "") : norm;
  }
  return { root: "discourse", title: title || url.hostname, text: normMd([`# ${title || url.hostname}`, ...posts].join("\n\n")), facts: [{ label: "页面类型", value: "discourse" }, { label: "已加载帖子", value: String(nodes.length) }, { label: "已选帖子", value: String(posts.length) }] };
}

function extractXThread(doc: Document, url: URL, meta: DocumentMetaIndex): PlatRes | undefined {
  const isTop = (el: Element) => !el.parentElement?.closest(ltag(el));
  const isRec = (t: string) => /^(discover more|relevant people|who to follow|what'?s happening|trending|more posts|you might like|发现更多|相关用户|推荐|趋势|正在发生)/iu.test(t);
  let tweets: Element[] = [];
  for (const cell of Array.from(doc.querySelectorAll("[data-testid='cellInnerDiv']"))) {
    if (isRec(normWs(cell.querySelector("h1, h2, h3, [role='heading']")?.textContent ?? "")) || (!cell.querySelector("article[data-testid='tweet']") && isRec(normWs(cell.textContent ?? "")))) break;
    const tw = Array.from(cell.querySelectorAll("article[data-testid='tweet']")).find((t) => isTop(t) && Boolean(t.querySelector("[data-testid='tweetText']")));
    if (tw) tweets.push(tw);
  }
  if (!tweets.length) tweets = Array.from(doc.querySelectorAll("article[data-testid='tweet']")).filter((t) => isTop(t) && Boolean(t.querySelector("[data-testid='tweetText']")));
  const title = findXTitle(doc, url, meta) || normWs(doc.title ?? "") || url.hostname;
  const posts = tweets.map((tw, i) => {
    const un = tw.querySelector("[data-testid='User-Name']");
    let author = "";
    if (un) {
      const sp = Array.from(new Set(Array.from(un.querySelectorAll("span")).map((s) => normWs(s.textContent ?? "")).filter(Boolean)));
      const h = sp.find((s) => s.startsWith("@")) || "", n = sp.find((s) => !s.startsWith("@") && s !== h) || "";
      author = [n, h].filter(Boolean).join(" ");
    }
    const bEl = tw.querySelector("[data-testid='tweetText']");
    if (!bEl) return "";
    let body = nodeToMd(bEl);
    if (i === 0) {
      const a = normWs(author), hd = a.split(" ").find((p) => p.startsWith("@")) ?? "", an = normWs(a.replace(hd, "")), tl = normWs(title);
      const eq = (x: string, y: string) => Boolean(y) && x.toLocaleLowerCase() === y.toLocaleLowerCase();
      const ls = body.split("\n");
      let st = 0;
      while (st < ls.length) {
        const nm = normWs(ls[st].replace(/^#{1,6}\s+/u, "").replace(/^[-*]\s+/u, "").replace(/[*_`]/gu, ""));
        if (!nm || eq(nm, an) || eq(nm, hd) || eq(nm, a) || eq(nm, tl) || /^\d{1,3}(?:[,\s]\d{3})*$/.test(nm)) st += 1; else break;
      }
      if (st > 0) body = ls.slice(st).join("\n");
    }
    body = normMd(body);
    return !body ? "" : `${i === 0 || !author ? `## ${i === 0 ? "推文" : `回复 #${i}`}` : `## 回复 #${i} ${author}`}\n\n${body}`;
  }).filter(Boolean);
  if (!posts.length) return undefined;
  return { root: "x-thread", title, text: normMd([`# ${title}`, ...posts].join("\n\n")), facts: [{ label: "页面类型", value: "x-thread" }, { label: "已加载推文", value: String(doc.querySelectorAll("article[data-testid='tweet'] [data-testid='tweetText']").length) }, { label: "已选推文", value: String(posts.length) }] };
}

function isWxNoise(el: Element): boolean {
  if (WX_NOISE_TAGS.has(ltag(el)) || el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return true;
  const c = el.getAttribute("class") ?? "", id = el.getAttribute("id") ?? "";
  if ((c && (c.includes("advert") || c.includes("sponsor") || c.includes("recommend"))) || (id && (id.includes("advert") || id.includes("sponsor")))) return true;
  if (el.hasAttribute("style")) { const st = (el.getAttribute("style") ?? "").toLowerCase().replace(/\s+/g, ""); if (st.includes("display:none") || st.includes("visibility:hidden")) return true; }
  return false;
}

function readWxInline(n: Node): string {
  if (n.nodeType === 3) return n.nodeValue ?? "";
  if (n.nodeType !== 1 || isWxNoise(n as Element)) return "";
  if (ltag(n as Element) === "br") return " ";
  let out = "";
  for (let c = n.firstChild; c; c = c.nextSibling) out += readWxInline(c);
  return out;
}

function readWxMd(n: Node, isRoot = false): string {
  if (n.nodeType === 3) return normWs(n.nodeValue ?? "");
  if (n.nodeType !== 1) return "";
  const el = n as Element;
  if (!isRoot && isWxNoise(el)) return "";
  const t = ltag(el);
  if (t === "h1" || t === "h2" || t === "h3") { const s = normWs(readWxInline(el)); return s ? `${"#".repeat(t.charCodeAt(1) - 48)} ${s}\n` : ""; }
  if (t === "p") { const s = normWs(readWxInline(el)); return s ? `${s}\n` : ""; }
  if (t === "li") { const s = normWs(readWxInline(el)); return s ? `- ${s}` : ""; }
  if (t === "pre" || t === "code") return `\`\`\`\n${el.textContent?.trim() ?? ""}\n\`\`\`\n`;
  if (t === "br") return "\n";
  const parts: string[] = [];
  if (t !== "ul" && t !== "ol" && t !== "blockquote") {
    let blk = false;
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (WX_BLK_TAGS.has(ltag(c))) { blk = true; break; }
    if (!blk) { const s = normWs(readWxInline(el)); return s ? `${s}\n` : ""; }
  }
  for (let c = el.firstChild; c; c = c.nextSibling) { const p = readWxMd(c); if (p) parts.push(p); }
  const j = parts.join("\n").trim();
  return !j ? "" : t === "blockquote" ? `${j.split("\n").map((l) => `> ${l}`).join("\n")}\n` : `${j}\n`;
}

function extractWeChat(doc: Document, url: URL, meta: DocumentMetaIndex): PlatRes | undefined {
  const el = doc.querySelector("#js_content, .rich_media_content");
  if (!el) return undefined;
  const md = normMd(readWxMd(el, true));
  if (!md) return undefined;
  const h = normWs(doc.querySelector("#activity-name, .rich_media_title")?.textContent ?? ""), mt = findMetaTitle(doc, meta), rd = normWs(doc.title ?? "");
  const title = h || mt || (rd === "微信公众平台" ? "" : rd) || rd || url.hostname;
  return { root: "wechat", title, text: h && !/^#{1,6}\s+\S/u.test(md) ? normMd(`# ${h}\n\n${md}`) : md, facts: [{ label: "页面类型", value: "wechat" }, { label: "已选正文区", value: describeEl(el) }] };
}

function cleanXTitle(raw: string): string | undefined {
  const t = normWs(raw).replace(/\s+[/-]\s+X$/iu, "").trim();
  if (!t || isXChrome(t) || t.startsWith("@")) return undefined;
  const c = normWs(t.match(/^[^:：]{1,80}(?:\s+on\s+X|在\s*X\s*上)?\s*[:：]\s*[“"'](.+?)[”"']?$/iu)?.[1] || t);
  return c && !isXChrome(c) ? c : undefined;
}

function findXTitle(doc: Document, url: URL, meta?: DocumentMetaIndex): string | undefined {
  if (!isXHost(url.hostname) || !url.pathname.includes("/status/")) return undefined;
  const mt = cleanXTitle(findMetaTitle(doc, meta));
  if (mt) return mt;
  const art = doc.querySelector("article[data-testid='tweet'], article");
  if (art) { const h = Array.from(art.querySelectorAll("h1, [role='heading'], [data-testid*='title' i]")).map((n) => cleanXTitle(n.textContent ?? "")).find(Boolean); if (h) return h; }
  const tw = doc.querySelector("[data-testid='tweetText']");
  if (!tw) return undefined;
  const lines: string[] = [];
  let cur = "";
  const push = () => { const s = normWs(cur); if (s) lines.push(s); cur = ""; };
  const walk = (n: Node) => { if (n.nodeType === 3) { cur += n.nodeValue ?? ""; return; } if (n.nodeType !== 1) return; const t = ltag(n as Element); if (t === "br") { push(); return; } for (let c = n.firstChild; c; c = c.nextSibling) walk(c); if (t === "div" || t === "p") push(); };
  for (let c = tw.firstChild; c; c = c.nextSibling) walk(c);
  push();
  return lines[0] ? (lines[0].length > 90 ? `${lines[0].slice(0, 87)}...` : lines[0]) : undefined;
}

const findMetaTitle = (doc: Document, m?: DocumentMetaIndex): string => normWs(m ? (m.byProperty.get("og:title") || m.byName.get("twitter:title") || m.byName.get("title") || "") : (doc.querySelector<HTMLMetaElement>("meta[property='og:title'], meta[name='twitter:title'], meta[name='title']")?.content ?? ""));
const isPlaceholderH = (t: string) => /^(untitled|new (prompt|chat|document|conversation|note))\b/i.test(t);

function findTitle(root: Element, doc: Document, url: URL, meta: DocumentMetaIndex, snap: DomSnap): string {
  const xt = findXTitle(doc, url, meta);
  if (xt) return xt;
  const firstAlive = (tag: string) => { const list = root.getElementsByTagName(tag); for (let i = 0; i < list.length; i += 1) { const idx = snap.index.get(list[i]); if (idx === undefined || snap.alive[idx]) return normWs(readAliveText(list[i], snap)); } return ""; };
  const h1 = firstAlive("h1"); if (h1 && !isPlaceholderH(h1)) return h1;
  const mt = findMetaTitle(doc, meta); if (mt && !isPlaceholderH(mt)) return mt;
  const dt = normWs(doc.title ?? ""); if (dt) return dt;
  const h2 = firstAlive("h2"); if (h2 && !isPlaceholderH(h2)) return h2;
  return url.hostname;
}

function nodeToMd(node: Node, snap?: DomSnap): string {
  if (node.nodeType === 3) return normWs(node.nodeValue ?? "");
  if (node.nodeType !== 1) return "";
  const el = node as Element, idx = snap?.index.get(el);
  if (idx !== undefined && !snap!.alive[idx]) return "";
  const tag = idx !== undefined ? snap!.tag[idx] : ltag(el), rd = () => (snap ? readAliveText(el, snap) : (el.textContent ?? ""));
  if (tag === "h1" || tag === "h2" || tag === "h3") return `${"#".repeat(tag.charCodeAt(1) - 48)} ${normWs(rd())}\n`;
  if (tag === "p") return `${normWs(rd())}\n`;
  if (tag === "li") return `- ${normWs(rd())}`;
  if (tag === "pre" || tag === "code") return `\`\`\`\n${rd().trim()}\n\`\`\`\n`;
  if (tag === "br") return "\n";
  const parts: string[] = [];
  for (let c = el.firstChild; c; c = c.nextSibling) { const p = nodeToMd(c, snap); if (p) parts.push(p); }
  if (tag === "ul" || tag === "ol") return `${parts.join("\n")}\n`;
  if (tag === "blockquote") return `${parts.join("\n").trim().split("\n").map((l) => `> ${l}`).join("\n")}\n`;
  const j = parts.join(tag.charCodeAt(0) === 104 ? "" : "\n").trim();
  return j ? `${j}\n` : "";
}

const mdToPlain = (md: string): string => normWs(md.replace(/```[^\n]*\n([\s\S]*?)\n```/gu, "$1").replace(/^(?:#{1,6}\s+|\s*[-*]\s+|\s*\d+[.)]\s+|>\s?)/gmu, "").replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1").replace(/[*_`]/gu, ""));

function platformDiag(doc: Document, p: SourcePayload, rootName: string, facts: SourceExtractionStageFact[] = []): ReadableExtractionDiagnostics {
  const root = doc.body ?? doc.documentElement;
  let bLen = 0;
  if (root) {
    if (!root.getElementsByTagName("script").length && !root.getElementsByTagName("style").length && !root.getElementsByTagName("noscript").length) bLen = normLen(root.textContent ?? "");
    else {
      const walk = (n: Node) => { for (let c = n.firstChild; c; c = c.nextSibling) { if (c.nodeType === 3) { const l = normLen(c.nodeValue ?? ""); if (l > 0) bLen += bLen > 0 ? l + 1 : l; } else if (c.nodeType === 1) { const t = (c as Element).tagName; if (t !== "SCRIPT" && t !== "STYLE" && t !== "NOSCRIPT") walk(c); } } };
      walk(root);
    }
  }
  return { bodyTextLength: bLen, selectedTextLength: normLen(p.text), selectedRoot: rootName, candidateCount: 0, candidates: [], mergedBlockCount: 1, facts, removedNodeCounts: Object.fromEntries(BP_KEYS.map((k) => [k, 0])) as Record<BoilerplateGroupKey, number> };
}

function describeEl(el: Element): string {
  let cls = "";
  for (let i = 0; i < el.classList.length && i < 3; i += 1) cls += `.${el.classList[i]}`;
  return `${ltag(el)}${el.id ? `#${el.id}` : ""}${cls}`;
}

function extractSchemaOrg(doc: Document, minW = 0): { text: string; title: string } | undefined {
  const scripts = doc.getElementsByTagName("script"), items: unknown[] = [];
  for (let i = 0; i < scripts.length; i += 1) {
    if (scripts[i].getAttribute("type") !== "application/ld+json") continue;
    try {
      const parsed = JSON.parse((scripts[i].textContent ?? "").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "").replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim()) as unknown;
      if (parsed && typeof parsed === "object" && Array.isArray((parsed as Record<string, unknown>)["@graph"])) items.push(...((parsed as Record<string, unknown>)["@graph"] as unknown[]));
      else items.push(parsed);
    } catch { /* ignore */ }
  }
  const find = (v: unknown, d = 0): { text: string; title: string } | undefined => {
    if (!v || d > 10) return undefined;
    for (const it of Array.isArray(v) ? v : [v]) {
      if (Array.isArray(it)) { const h = find(it, d + 1); if (h) return h; continue; }
      if (!it || typeof it !== "object") continue;
      const o = it as Record<string, unknown>, tv = typeof o.text === "string" ? o.text : typeof o.articleBody === "string" ? o.articleBody : "";
      if (tv.trim()) return { text: tv, title: typeof o.headline === "string" ? o.headline : "" };
      if (Array.isArray(o["@graph"])) { const h = find(o["@graph"], d + 1); if (h) return h; }
    }
    return undefined;
  };
  const found = items.length ? find(items) : undefined;
  if (!found || (minW > 0 && countNonWs(found.text) <= minW)) return undefined;
  let plain = found.text;
  if (plain.includes("<")) plain = plain.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  if (plain.includes("&")) plain = decodeXmlText(plain);
  return { text: normWs(plain), title: found.title };
}

function flattenShadows(liveRoot: Element, cloneRoot: Element, doc: Document): void {
  const liveEls = Array.from(liveRoot.querySelectorAll("*")), cloneEls = Array.from(cloneRoot.querySelectorAll("*"));
  if (liveEls.length !== cloneEls.length) return;
  for (let i = liveEls.length - 1; i >= 0; i -= 1) {
    const html = (liveEls[i] as Element & { shadowRoot?: ShadowRoot }).shadowRoot?.innerHTML;
    if (!html || !cloneEls[i]) continue;
    const tpl = doc.createElement("template");
    setTrustedInnerHTML(tpl, html);
    if (cloneEls[i].tagName.includes("-")) { const d = doc.createElement("div"); d.appendChild(tpl.content); cloneEls[i].parentNode?.replaceChild(d, cloneEls[i]); }
    else { cloneEls[i].textContent = ""; cloneEls[i].appendChild(tpl.content); }
  }
}
