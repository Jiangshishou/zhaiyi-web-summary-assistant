import Defuddle from "defuddle";
import { Readability } from "@mozilla/readability";
import { buildDocumentMetaIndex, buildSourceMetadata, type DocumentMetaIndex } from "../content/sourcePayload";
import { setTrustedInnerHTML } from "../content/trustedHtml";
import { buildContentBlocksFromMarkdown, extractMissingSupplements, stripImageAnchors } from "../shared/contentBlocks";
import type {
  SourceContentBlock,
  SourceExtractionDiagnostics,
  SourceExtractionStageFact,
  SourceImageCandidate,
  SourcePayload
} from "../shared/types";
import { prepareClonedDocument } from "./domPrep";
import { MAX_IMAGE_CANDIDATES, selectAndStampContentImages } from "./imageCandidates";
import { elementToGfmMarkdown, normalizeConvertedMarkdown } from "./markdownConvert";

export interface BaselineExtractHint {
  payload: SourcePayload;
  selectedRoot: string;
  bodyTextLength: number;
  candidateCount: number;
  mergedBlockCount: number;
  isDashboard: boolean;
  dashboardSvgTexts: string[];
  removedSummary?: string;
  lowConfidence: boolean;
}

export interface PageExtractorRunOptions {
  baseline?: BaselineExtractHint;
}

const normWs = (t: string): string => t.replace(/\s+/gu, " ").trim();
const countNonWs = (t: string): number => t.replace(/\s+/gu, "").length;
const mdToPlain = (md: string): string =>
  normWs(
    stripImageAnchors(md)
      .replace(/```[^\n]*\n([\s\S]*?)\n```/gu, "$1")
      .replace(/^(?:#{1,6}\s+|\s*[-*]\s+|\s*\d+[.)]\s+|>\s?)/gmu, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
      .replace(/[*_`]/gu, "")
  );

const isXHost = (h: string) => h === "x.com" || h.endsWith(".x.com") || h === "twitter.com" || h.endsWith(".twitter.com");
const isXChrome = (t: string) => /^(x|twitter|文章|post|posts|home|timeline|notifications|messages)$/iu.test(t);
const REDDIT_COLLAPSED_RE = /(?:load|view|show)\s+more|more comments|continue this thread|查看更多|加载更多|展开/u;
const HAS_DATE_RE = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{4}-\d{1,2}-\d{1,2}/iu;
const INNER_NOISE_RE = /(?:^|[\s_-])(?:ad|ads|advert|advertisement|sponsor|sponsored|newsletter|recommend|recommended|recommendation|related|share-tools|share-buttons|social-share)(?:$|[\s_-])/iu;
const MENU_NOISE_RE = /(?:^|\s)(?:menu|nav-menu|action-menu|toolbar-menu)(?:$|\s)/iu;

function isShortTextBoilerplate(t: string): boolean {
  if (/^\d{1,6}\s+(?:Likes?|Comments?|Shares?|Retweets?|Reposts?|Restacks?|赞|评论|分享|人已读)$/iu.test(t)) return true;
  if (/^(?:Leave a (?:comment|reply)|Comments?|pinned|Loading\.\.\.|Share this|Follow us)$/iu.test(t)) return true;
  if (/(?:subscribe|sign[- ]?up|get (?:the )?(?:latest|updates)|不要错过|订阅)[\s\S]{0,40}(?:newsletter|email|简报|资讯|邮件)/iu.test(t) || /订阅[\s\S]{0,40}(?:电子报|推送|周刊|邮件)/u.test(t)) return true;
  if (t.length <= 80 && /^(?:posted\s+)?by\s+(?!\d{4})\S/iu.test(t)) return true;
  if (HAS_DATE_RE.test(t)) {
    const res = t.replace(HAS_DATE_RE, " ")
      .replace(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/giu, " ")
      .replace(/\b\d+(?:st|nd|rd|th)?\b|\b\d+\s*min(?:ute)?s?\b|\bread(?:ing)?\s*time\b|\bmin(?:ute)?s?\b|\bread\b/giu, " ")
      .replace(/[|·•–—\-,:.\s]+/gu, "");
    if (res.length < 8) return true;
  }
  return false;
}

/**
 * Cleans residual inner ad/share/newsletter/social-counter boilerplate that Defuddle's
 * relaxed short-page retry can leave inside the selected article container.
 */
function cleanResidualInnerNoise(container: Element): void {
  const nodes = Array.from(container.querySelectorAll("*"));
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const el = nodes[i];
    if (!el.parentNode || el === container) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "main" || tag === "article" || tag === "pre" || tag === "code" || tag === "table") continue;
    if (el.querySelector("main, article, pre, table")) continue;
    const cls = el.getAttribute("class") ?? "";
    const id = el.getAttribute("id") ?? "";
    const aria = (el.getAttribute("aria-label") ?? "").toLowerCase();
    const text = normWs(el.textContent ?? "");
    const pCount = el.getElementsByTagName("p").length;
    const hasMedia = el.querySelector("img, picture") !== null;

    if (
      (INNER_NOISE_RE.test(cls) || INNER_NOISE_RE.test(id) || aria.includes("share") || aria.includes("分享") || (MENU_NOISE_RE.test(cls) && pCount < 2 && text.length <= 160)) &&
      pCount < 2 &&
      text.length <= 240
    ) {
      el.remove();
      continue;
    }
    if (
      !hasMedia &&
      text.length > 0 &&
      text.length <= 120 &&
      (tag === "p" || tag === "div" || tag === "span" || tag === "li" || tag === "aside") &&
      isShortTextBoilerplate(text)
    ) {
      el.remove();
    }
  }
}

function parseHtmlToElement(html: string, doc: Document): Element | undefined {
  if (!html.trim()) return undefined;
  const tpl = doc.createElement("template");
  setTrustedInnerHTML(tpl, html);
  const div = doc.createElement("div");
  div.appendChild(tpl.content);
  return div;
}

function describeEl(el: Element): string {
  let cls = "";
  for (let i = 0; i < el.classList.length && i < 3; i += 1) cls += `.${el.classList[i]}`;
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`;
}

function measureBodyLength(doc: Document): number {
  const root = doc.body ?? doc.documentElement;
  if (!root) return 0;
  let total = 0;
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const s = normWs(c.nodeValue ?? "");
        if (s) total += total > 0 ? s.length + 1 : s.length;
      } else if (c.nodeType === 1) {
        const tag = (c as Element).tagName;
        if (tag !== "SCRIPT" && tag !== "STYLE" && tag !== "NOSCRIPT") walk(c);
      }
    }
  };
  walk(root);
  return total;
}

function findMetaTitle(doc: Document, m?: DocumentMetaIndex): string {
  return normWs(
    m
      ? (m.byProperty.get("og:title") || m.byName.get("twitter:title") || m.byName.get("title") || "")
      : (doc.querySelector<HTMLMetaElement>("meta[property='og:title'], meta[name='twitter:title'], meta[name='title']")?.content ?? "")
  );
}

function cleanXTitle(raw: string): string | undefined {
  const t = normWs(raw).replace(/\s+[/-]\s+X$/iu, "").trim();
  if (!t || isXChrome(t) || t.startsWith("@")) return undefined;
  const c = normWs(t.match(/^[^:：]{1,80}(?:\s+on\s+X|在\s*X\s*上)?\s*[:：]\s*[“"'](.+?)[”"']?$/iu)?.[1] || t);
  return c && !isXChrome(c) ? c : undefined;
}

function findXTitle(doc: Document, url: URL, meta?: DocumentMetaIndex): string | undefined {
  if (!isXHost(url.hostname) || (!url.pathname.includes("/status/") && !url.pathname.includes("/article/"))) return undefined;
  const articleTitle = cleanXTitle(doc.querySelector("[data-testid='twitter-article-title']")?.textContent ?? "");
  if (articleTitle) return articleTitle;
  const mt = cleanXTitle(findMetaTitle(doc, meta));
  if (mt) return mt;
  const art = doc.querySelector("article[data-testid='tweet'], article");
  if (art) {
    const h = Array.from(art.querySelectorAll("h1, [role='heading'], [data-testid*='title' i]"))
      .map((n) => cleanXTitle(n.textContent ?? ""))
      .find(Boolean);
    if (h) return h;
  }
  const tw = doc.querySelector("[data-testid='tweetText']");
  if (!tw) return undefined;
  const lines: string[] = [];
  let cur = "";
  const push = () => { const s = normWs(cur); if (s) lines.push(s); cur = ""; };
  const walk = (n: Node) => {
    if (n.nodeType === 3) { cur += n.nodeValue ?? ""; return; }
    if (n.nodeType !== 1) return;
    const t = (n as Element).tagName.toLowerCase();
    if (t === "br") { push(); return; }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
    if (t === "div" || t === "p") push();
  };
  for (let c = tw.firstChild; c; c = c.nextSibling) walk(c);
  push();
  return lines[0] ? (lines[0].length > 90 ? `${lines[0].slice(0, 87)}...` : lines[0]) : undefined;
}

function stampBlockIdsOnImages(blocks: SourceContentBlock[], images: SourceImageCandidate[]): SourceImageCandidate[] {
  if (!images.length || !blocks.length) return images;
  const anchorToBlock = new Map<string, string>();
  for (const b of blocks) {
    for (const m of b.text.matchAll(/<!--ym-img:(img-\d+)-->/gu)) {
      if (m[1] && !anchorToBlock.has(m[1])) anchorToBlock.set(m[1], b.id);
    }
  }
  return images.map((img) => {
    const bid = anchorToBlock.get(img.id);
    return bid ? { ...img, blockId: bid } : img;
  });
}

function buildDiagnostics(
  params: {
    selectedRoot: string;
    selectedTextLength: number;
    bodyTextLength: number;
    candidateCount: number;
    mergedBlockCount: number;
    lowConfidence: boolean;
    extraFacts?: SourceExtractionStageFact[];
    removedSummary?: string;
  }
): SourceExtractionDiagnostics {
  const facts: SourceExtractionStageFact[] = [
    { label: "选中区域", value: params.selectedRoot },
    { label: "正文长度", value: String(params.selectedTextLength) },
    { label: "页面文本", value: String(params.bodyTextLength) },
    { label: "候选数", value: String(params.candidateCount) },
    { label: "合并块数", value: String(params.mergedBlockCount) },
    ...(params.extraFacts ?? []),
    ...(params.removedSummary ? [{ label: "清理节点", value: params.removedSummary }] : [])
  ];
  return {
    lowConfidence: params.lowConfidence,
    stages: [
      {
        id: "readable",
        status: params.lowConfidence ? "warning" : "success",
        label: "正文抽取",
        detail: params.lowConfidence ? "正文选择置信度偏低，可展开检查来源。" : "已抽取清洗后的正文。",
        facts
      },
      { id: "truncation", status: "success", label: "截断", detail: "正文抽取阶段未截断来源文本。" }
    ]
  };
}

interface PlatformResult {
  root: string;
  title: string;
  markdownWithAnchors: string;
  images: SourceImageCandidate[];
  facts: SourceExtractionStageFact[];
  defaultBlockKind?: SourceContentBlock["kind"];
}

function extractElementWithImages(
  sourceEl: Element,
  pageUrl: string,
  liveDimensions: Map<string, { width: number; height: number }>,
  collectedImages: SourceImageCandidate[],
  stripSelector?: string
): string {
  const clone = sourceEl.cloneNode(true) as Element;
  if (stripSelector) clone.querySelectorAll(stripSelector).forEach((n) => n.remove());
  const remaining = MAX_IMAGE_CANDIDATES - collectedImages.length;
  if (remaining > 0) {
    const existingIds = collectedImages.length;
    const found = selectAndStampContentImages(clone, pageUrl, liveDimensions, remaining);
    for (let i = 0; i < found.length; i += 1) {
      const nextNum = existingIds + i + 1;
      const oldId = found[i].id;
      const newId = `img-${nextNum}`;
      if (oldId !== newId) {
        const stamped = clone.querySelector(`[data-ym-img-id="${oldId}"]`);
        stamped?.setAttribute("data-ym-img-id", newId);
        found[i].id = newId;
      }
      if (!collectedImages.some((c) => c.url === found[i].url)) {
        collectedImages.push(found[i]);
      }
    }
  }
  return elementToGfmMarkdown(clone, pageUrl);
}

function extractPlatformEnhanced(
  doc: Document,
  url: URL,
  meta: DocumentMetaIndex,
  liveDimensions: Map<string, { width: number; height: number }>
): PlatformResult | undefined {
  const h = url.hostname;
  const pageUrl = url.href;
  const images: SourceImageCandidate[] = [];

  // 1. GitHub (preserve exact facts + GFM tables/code/images)
  if (h === "github.com" || h.endsWith(".github.com")) {
    const p = url.pathname;
    const sub = /\/issues\/\d+(?:\/|$)/i.test(p) ? "github-issue"
      : /\/pull\/\d+(?:\/|$)/i.test(p) ? "github-pr"
      : /\/discussions\/\d+(?:\/|$)/i.test(p) ? "github-discussion"
      : /\/wiki(?:\/|$)/i.test(p) ? "github-wiki"
      : /\/releases(?:\/tag\/|\/|$)/i.test(p) ? "github-release"
      : /\/blob\//i.test(p) ? "github-blob"
      : doc.querySelector("article.markdown-body, .markdown-body.entry-content") ? "github-readme"
      : "github-markdown";
    const all = Array.from(doc.querySelectorAll(".markdown-body")).filter(
      (b) => !b.closest("template,[hidden],[aria-hidden='true']") && normWs(b.textContent ?? "").length > 0
    );
    if (!all.length) return undefined;
    const sel = sub === "github-wiki"
      ? "#wiki-body .markdown-body, .wiki-body .markdown-body"
      : sub === "github-release"
        ? ".release-entry .markdown-body, [data-testid='release-body'], .markdown-body"
        : sub === "github-readme" || sub === "github-blob"
          ? "article.markdown-body, .markdown-body.entry-content, .Box-body .markdown-body"
          : ".js-discussion .markdown-body, #discussion_bucket .markdown-body, .discussion-thread .markdown-body, .timeline-comment .markdown-body, .review-comment .markdown-body, .markdown-body";
    const subB = Array.from(doc.querySelectorAll(sel)).filter((b) => all.includes(b));
    const picked = (subB.length ? subB : all).filter(
      (b) => b.closest(".timeline-comment,.review-comment,.discussion-comment") || !b.closest(".file,.js-file,.blob-wrapper,.blob-code,.js-diff-progressive-container,[data-testid='diff-file']")
    );
    if (!picked.length) return undefined;
    const first = picked[0];
    const h1 = normWs(first.querySelector("h1")?.textContent ?? "");
    const hd = normWs(first.querySelector("h1, h2")?.textContent ?? "");
    const rawT = normWs(doc.title ?? "");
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
    const blocks = picked.map((b, i) => {
      const md = extractElementWithImages(b, pageUrl, liveDimensions, images);
      return !md ? "" : picked.length === 1 ? md : `## ${i === 0 ? "正文" : `评论 #${i}`}\n\n${md}`;
    }).filter(Boolean);
    if (!blocks.length) return undefined;
    const text = normalizeConvertedMarkdown(picked.length === 1 && /^#{1,6}\s+\S/u.test(blocks[0]) ? blocks[0] : [`# ${title}`, ...blocks].join("\n\n"));
    return {
      root: "github",
      title,
      markdownWithAnchors: text,
      images,
      defaultBlockKind: picked.length > 1 ? "post" : "section",
      facts: [
        { label: "页面类型", value: sub },
        { label: "已加载 Markdown", value: String(all.length) },
        { label: "已选 Markdown", value: String(picked.length) }
      ]
    };
  }

  // 2. Reddit (Shreddit posts + comments + media/gallery images + GFM)
  if (h === "reddit.com" || h.endsWith(".reddit.com")) {
    const postNodes = Array.from(doc.querySelectorAll("shreddit-post"));
    const commentNodes = Array.from(doc.querySelectorAll("shreddit-comment"));
    if (!postNodes.length && !commentNodes.length) return undefined;
    const readPT = (p: Element) =>
      normWs(
        p.getAttribute("post-title") ||
        p.querySelector("[slot='title']")?.textContent ||
        Array.from(p.querySelectorAll("h1, h2")).find(
          (n) => !n.closest("[slot='text-body'], [slot='body'], [slot='comment'], shreddit-post-text-body, .md, .usertext-body")
        )?.textContent || ""
      );
    const posts = postNodes.map((p, i) => {
      const pt = readPT(p);
      const bEl = p.querySelector("[slot='text-body'], shreddit-post-text-body");
      const body = bEl ? extractElementWithImages(bEl, pageUrl, liveDimensions, images) : "";
      // Also capture post-level media/gallery screenshots outside text-body (common on image/meme/tech posts).
      const mediaAnchors: string[] = [];
      const mediaWrap = p.querySelector("[slot='post-media-container'], gallery-carousel, shreddit-aspect-ratio");
      if (mediaWrap && images.length < MAX_IMAGE_CANDIDATES) {
        const clone = mediaWrap.cloneNode(true) as Element;
        const found = selectAndStampContentImages(clone, pageUrl, liveDimensions, MAX_IMAGE_CANDIDATES - images.length);
        for (const img of found) {
          if (images.some((c) => c.url === img.url)) continue;
          const id = `img-${images.length + 1}`;
          images.push({ ...img, id });
          mediaAnchors.push(`<!--ym-img:${id}-->`);
        }
      }
      if (!pt && !body && !mediaAnchors.length) return "";
      const a = normWs(p.getAttribute("author") || p.querySelector("[slot='authorName']")?.textContent || "");
      const metaParts = [
        a ? `作者：${a.startsWith("u/") ? a : `u/${a}`}` : "",
        p.getAttribute("score") ? `分数：${normWs(p.getAttribute("score")!)}` : "",
        p.getAttribute("comment-count") ? `评论：${normWs(p.getAttribute("comment-count")!)}` : "",
        p.querySelector("[slot='post-flair']")?.textContent ? `标签：${normWs(p.querySelector("[slot='post-flair']")!.textContent!)}` : "",
        (p.getAttribute("content-href") || p.getAttribute("permalink")) ? `链接：${normWs(p.getAttribute("content-href") || p.getAttribute("permalink") || "")}` : ""
      ].filter(Boolean);
      return [`## ${pt || `Post ${i + 1}`}`, ...(metaParts.length ? [metaParts.join(" · ")] : []), ...(body ? ["", body] : []), ...(mediaAnchors.length ? ["", mediaAnchors.join("\n\n")] : [])].join("\n");
    }).filter(Boolean);

    const comments = commentNodes.map((c, i) => {
      const bEl = c.querySelector("[slot='comment'], [slot='body'], [slot='text-body'], .md, .usertext-body");
      if (!bEl) return "";
      const body = extractElementWithImages(bEl, pageUrl, liveDimensions, images, "shreddit-comment");
      if (!body) return "";
      const a = normWs(c.getAttribute("author") || c.querySelector("[slot='authorName'], [slot='author']")?.textContent || "");
      const sc = normWs(c.getAttribute("score") || c.querySelector("[slot='score']")?.textContent || "");
      const lnk = normWs(c.getAttribute("permalink") || c.getAttribute("content-href") || "");
      const head = a ? `### #${i + 1} ${a.startsWith("u/") ? a : `u/${a}`}` : `### #${i + 1}`;
      const metaLine = [sc ? `分数：${sc}` : "", lnk ? `链接：${lnk}` : ""].filter(Boolean).join(" · ");
      return [head, metaLine, "", body].filter((l, idx) => idx === 2 || l).join("\n");
    }).filter(Boolean);

    if (!posts.length && !comments.length) return undefined;
    const scopes = doc.querySelectorAll("shreddit-comment-tree, shreddit-more-comments, main");
    let collapsed = 0;
    if (scopes.length) {
      const seen = new Set<Element>();
      for (const sc of Array.from(scopes)) {
        if (sc.matches("shreddit-comment-tree, shreddit-more-comments") && !seen.has(sc)) {
          seen.add(sc);
          if (REDDIT_COLLAPSED_RE.test(normWs(sc.textContent ?? ""))) collapsed += 1;
        }
        for (const n of Array.from(sc.querySelectorAll("button, a, shreddit-more-comments"))) {
          if (!seen.has(n)) {
            seen.add(n);
            if (REDDIT_COLLAPSED_RE.test(normWs(n.textContent ?? ""))) collapsed += 1;
          }
        }
      }
    } else {
      collapsed = Array.from(doc.querySelectorAll("button,a,shreddit-comment-tree,shreddit-more-comments"))
        .filter((n) => REDDIT_COLLAPSED_RE.test(normWs(n.textContent ?? ""))).length;
    }
    const isPost = /^\/r\/[^/]+\/comments\/[^/]+/i.test(url.pathname);
    const pt = postNodes[0] ? readPT(postNodes[0]) : "";
    const dt = normWs(doc.title ?? "");
    const subM = url.pathname.match(/^\/r\/([^/]+)/i)?.[1];
    const sub = postNodes[0]?.getAttribute("subreddit-prefixed-name") || (subM ? `r/${decodeURIComponent(subM)}` : "");
    const title = (isPost && (pt || dt)) || sub || dt || url.hostname;
    return {
      root: "reddit",
      title,
      markdownWithAnchors: normalizeConvertedMarkdown([`# ${title}`, ...posts, ...(comments.length ? ["## 评论", ...comments] : [])].join("\n\n")),
      images,
      defaultBlockKind: "post",
      facts: [
        { label: "页面类型", value: "reddit" },
        { label: "已加载帖子", value: String(postNodes.length) },
        { label: "已选帖子", value: String(posts.length) },
        { label: "已加载评论", value: String(commentNodes.length) },
        { label: "已选评论", value: String(comments.length) },
        ...(collapsed ? [{ label: "折叠入口", value: String(collapsed) }] : [])
      ]
    };
  }

  // 3. Discourse / Linux.do (preserves lightbox full-res screenshots, GFM tables, code langs, quotes for dedupe)
  if (
    /\/t\//.test(url.pathname) &&
    Boolean(doc.querySelector("#topic-title, .topic-post .cooked, article[id^='post_'] .cooked")) &&
    (h === "linux.do" || h.endsWith(".linux.do") || meta.hasDiscourseGenerator || Boolean(doc.querySelector("#reply-control, .topic-status-info")))
  ) {
    const art = doc.querySelectorAll("article[id^='post_']");
    const nodes = art.length ? art : doc.querySelectorAll(".topic-post");
    const posts = Array.from(nodes).map((p, i) => {
      const cooked = p.querySelector(".cooked");
      if (!cooked) return "";
      const body = extractElementWithImages(cooked, pageUrl, liveDimensions, images, ".lightbox-wrapper .meta, .cooked-selection-barrier");
      if (!body) return "";
      const a = normWs(p.querySelector("[data-user-card], .topic-meta-data .names .first, .names .first")?.textContent ?? "");
      const id = p.closest("article[id^='post_']")?.id.replace(/^post_/, "") || String(i + 1);
      return `${a ? `## #${id} ${a}` : `## #${id}`}\n\n${body}`;
    }).filter(Boolean);
    if (!posts.length) return undefined;
    let title =
      normWs(doc.querySelector("#topic-title h1 a, #topic-title h1")?.textContent ?? "") ||
      normWs(Array.from(doc.querySelectorAll("h1 .fancy-title, h1")).find((n) => !n.closest(".cooked,.topic-post,article[id^='post_']"))?.textContent ?? "");
    if (!title) {
      const norm = normWs(doc.title ?? "");
      const parts = norm.split(/\s+-\s+/u).map(normWs).filter(Boolean);
      const hn = url.hostname.replace(/^www\./iu, "").toLocaleLowerCase();
      const hl = hn.split(".")[0]?.replace(/[-_]+/gu, " ") ?? "";
      const sn = (parts.at(-1) ?? "").toLocaleLowerCase();
      title = parts.length >= 2 && (sn === hn || sn === hl || (hn === "linux.do" && sn === "linux do"))
        ? (parts.length > 2 ? parts.slice(0, -2).join(" - ") : parts[0] ?? "")
        : norm;
    }
    return {
      root: "discourse",
      title: title || url.hostname,
      markdownWithAnchors: normalizeConvertedMarkdown([`# ${title || url.hostname}`, ...posts].join("\n\n")),
      images,
      defaultBlockKind: "post",
      facts: [
        { label: "页面类型", value: "discourse" },
        { label: "已加载帖子", value: String(nodes.length) },
        { label: "已选帖子", value: String(posts.length) }
      ]
    };
  }

  // 4. X / Twitter — X Articles go to Defuddle (XArticleExtractor); regular status threads use enhanced X extractor
  if (isXHost(h) && url.pathname.includes("/status/") && !doc.querySelector("[data-testid='twitterArticleRichTextView']")) {
    const isTop = (el: Element) => !el.parentElement?.closest(el.tagName.toLowerCase());
    const isRec = (t: string) => /^(discover more|relevant people|who to follow|what'?s happening|trending|more posts|you might like|发现更多|相关用户|推荐|趋势|正在发生)/iu.test(t);
    let tweets: Element[] = [];
    for (const cell of Array.from(doc.querySelectorAll("[data-testid='cellInnerDiv']"))) {
      if (
        isRec(normWs(cell.querySelector("h1, h2, h3, [role='heading']")?.textContent ?? "")) ||
        (!cell.querySelector("article[data-testid='tweet']") && isRec(normWs(cell.textContent ?? "")))
      ) break;
      const tw = Array.from(cell.querySelectorAll("article[data-testid='tweet']")).find(
        (t) => isTop(t) && Boolean(t.querySelector("[data-testid='tweetText'], [data-testid='tweetPhoto'] img"))
      );
      if (tw) tweets.push(tw);
    }
    if (!tweets.length) {
      tweets = Array.from(doc.querySelectorAll("article[data-testid='tweet'], article")).filter(
        (t) => isTop(t) && Boolean(t.querySelector("[data-testid='tweetText'], [data-testid='tweetPhoto'] img"))
      );
    }
    const title = findXTitle(doc, url, meta) || normWs(doc.title ?? "") || url.hostname;
    const posts = tweets.map((tw, i) => {
      const un = tw.querySelector("[data-testid='User-Name']");
      let author = "";
      if (un) {
        const sp = Array.from(new Set(Array.from(un.querySelectorAll("span")).map((s) => normWs(s.textContent ?? "")).filter(Boolean)));
        const handle = sp.find((s) => s.startsWith("@")) || "";
        const name = sp.find((s) => !s.startsWith("@") && s !== handle) || "";
        author = [name, handle].filter(Boolean).join(" ");
      }
      const bEl = tw.querySelector("[data-testid='tweetText']");
      let body = bEl ? elementToGfmMarkdown(bEl.cloneNode(true) as Element, pageUrl) : "";
      if (i === 0 && body) {
        const a = normWs(author);
        const hd = a.split(" ").find((p) => p.startsWith("@")) ?? "";
        const an = normWs(a.replace(hd, ""));
        const tl = normWs(title);
        const eq = (x: string, y: string) => Boolean(y) && x.toLocaleLowerCase() === y.toLocaleLowerCase();
        const ls = body.split("\n");
        let st = 0;
        while (st < ls.length) {
          const nm = normWs(ls[st].replace(/^#{1,6}\s+/u, "").replace(/^[-*]\s+/u, "").replace(/[*_`]/gu, ""));
          if (!nm || eq(nm, an) || eq(nm, hd) || eq(nm, a) || eq(nm, tl) || /^\d{1,3}(?:[,\s]\d{3})*$/.test(nm)) st += 1;
          else break;
        }
        if (st > 0) body = ls.slice(st).join("\n");
      }
      // Capture tweet screenshots (`[data-testid="tweetPhoto"] img`).
      const photoAnchors: string[] = [];
      const photos = Array.from(tw.querySelectorAll("[data-testid='tweetPhoto'] img"));
      for (const photo of photos) {
        if (images.length >= MAX_IMAGE_CANDIDATES) break;
        const wrap = doc.createElement("div");
        wrap.appendChild(photo.cloneNode(true));
        const found = selectAndStampContentImages(wrap, pageUrl, liveDimensions, 1);
        if (found[0] && !images.some((c) => c.url === found[0].url)) {
          const id = `img-${images.length + 1}`;
          images.push({ ...found[0], id });
          photoAnchors.push(`<!--ym-img:${id}-->`);
        }
      }
      body = normalizeConvertedMarkdown([body, ...photoAnchors].filter(Boolean).join("\n\n"));
      if (!body) return "";
      return `${i === 0 || !author ? `## ${i === 0 ? "推文" : `回复 #${i}`}` : `## 回复 #${i} ${author}`}\n\n${body}`;
    }).filter(Boolean);
    if (!posts.length) return undefined;
    return {
      root: "x-thread",
      title,
      markdownWithAnchors: normalizeConvertedMarkdown([`# ${title}`, ...posts].join("\n\n")),
      images,
      defaultBlockKind: "post",
      facts: [
        { label: "页面类型", value: "x-thread" },
        { label: "已加载推文", value: String(doc.querySelectorAll("article[data-testid='tweet'] [data-testid='tweetText']").length) },
        { label: "已选推文", value: String(posts.length) }
      ]
    };
  }

  // 5. Steam Workshop
  if ((h === "steamcommunity.com" || h.endsWith(".steamcommunity.com")) && /^\/sharedfiles\/filedetails\//i.test(url.pathname)) {
    const d = doc.querySelector("#highlightContent, .workshopItemDescription");
    if (!d) return undefined;
    const md = extractElementWithImages(d, pageUrl, liveDimensions, images);
    if (!md) return undefined;
    const title = normWs(doc.querySelector(".workshopItemTitle")?.textContent ?? "") || normWs(doc.title ?? "") || h;
    return {
      root: "steam-workshop",
      title,
      markdownWithAnchors: normalizeConvertedMarkdown(`# ${title}\n\n${md}`),
      images,
      facts: [{ label: "页面类型", value: "steam-workshop" }, { label: "已选描述区", value: describeEl(d) }]
    };
  }

  // 6. WeChat Official Account (`mp.weixin.qq.com`)
  if ((h === "mp.weixin.qq.com" || h.endsWith(".mp.weixin.qq.com")) && /^\/s(?:\/|$)/i.test(url.pathname)) {
    const el = doc.querySelector("#js_content, .rich_media_content");
    if (!el) return undefined;
    const wxClone = el.cloneNode(true) as Element;
    wxClone.querySelectorAll("script, style, noscript, iframe, [hidden], [aria-hidden='true']").forEach((n) => n.remove());
    for (const node of Array.from(wxClone.querySelectorAll("*"))) {
      if (!node.parentNode) continue;
      const cls = node.getAttribute("class") ?? "";
      const id = node.getAttribute("id") ?? "";
      const st = (node.getAttribute("style") ?? "").toLowerCase().replace(/\s+/gu, "");
      if (
        st.includes("display:none") ||
        st.includes("visibility:hidden") ||
        cls.includes("advert") ||
        cls.includes("sponsor") ||
        cls.includes("recommend") ||
        id.includes("advert") ||
        id.includes("sponsor")
      ) {
        node.remove();
      }
    }
    const md = extractElementWithImages(wxClone, pageUrl, liveDimensions, images);
    if (!md) return undefined;
    const heading = normWs(doc.querySelector("#activity-name, .rich_media_title")?.textContent ?? "");
    const mt = findMetaTitle(doc, meta);
    const rd = normWs(doc.title ?? "");
    const title = heading || mt || (rd === "微信公众平台" ? "" : rd) || rd || url.hostname;
    return {
      root: "wechat",
      title,
      markdownWithAnchors: heading && !/^#{1,6}\s+\S/u.test(md) ? normalizeConvertedMarkdown(`# ${heading}\n\n${md}`) : md,
      images,
      facts: [{ label: "页面类型", value: "wechat" }, { label: "已选正文区", value: describeEl(el) }]
    };
  }

  return undefined;
}

interface EngineCandidate {
  engine: "defuddle" | "readability";
  title?: string;
  markdownWithAnchors: string;
  plainLen: number;
  images: SourceImageCandidate[];
  extractorType?: string;
}

function runDefuddleCandidate(
  preparedDoc: Document,
  pageUrl: string,
  liveDimensions: Map<string, { width: number; height: number }>
): EngineCandidate | undefined {
  try {
    const defuddleDoc = preparedDoc.cloneNode(true) as Document;
    const parsed = new Defuddle(defuddleDoc, {
      url: pageUrl,
      removeImages: false,
      useAsync: false
    }).parse();
    const html = parsed?.content?.trim() ?? "";
    if (!html) return undefined;
    const contentEl = parseHtmlToElement(html, defuddleDoc);
    if (!contentEl) return undefined;
    cleanResidualInnerNoise(contentEl);
    const images = selectAndStampContentImages(contentEl, pageUrl, liveDimensions, MAX_IMAGE_CANDIDATES);
    const md = elementToGfmMarkdown(contentEl, pageUrl);
    const plainLen = countNonWs(stripImageAnchors(md));
    if (plainLen === 0 && images.length === 0) return undefined;
    return {
      engine: "defuddle",
      title: parsed.title?.trim() || undefined,
      markdownWithAnchors: md,
      plainLen,
      images,
      extractorType: parsed.extractorType || undefined
    };
  } catch (error) {
    console.warn("[YouMind] page-extractor: defuddle failed", error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

function runReadabilityCandidate(
  preparedDoc: Document,
  pageUrl: string,
  liveDimensions: Map<string, { width: number; height: number }>
): EngineCandidate | undefined {
  try {
    const readDoc = preparedDoc.cloneNode(true) as Document;
    const parsed = new Readability(readDoc, { charThreshold: 120 }).parse();
    const html = parsed?.content?.trim() ?? "";
    if (!html) return undefined;
    const contentEl = parseHtmlToElement(html, readDoc);
    if (!contentEl) return undefined;
    cleanResidualInnerNoise(contentEl);
    const images = selectAndStampContentImages(contentEl, pageUrl, liveDimensions, MAX_IMAGE_CANDIDATES);
    const md = elementToGfmMarkdown(contentEl, pageUrl);
    const plainLen = countNonWs(stripImageAnchors(md));
    if (plainLen === 0 && images.length === 0) return undefined;
    return {
      engine: "readability",
      title: parsed?.title?.trim() || undefined,
      markdownWithAnchors: md,
      plainLen,
      images
    };
  } catch (error) {
    console.warn("[YouMind] page-extractor: readability failed", error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

/**
 * Unified Defuddle + Readability + platform-enhanced page extractor.
 * Never mutates `liveDoc` (INV-EX-01).
 */
export function runEnhancedPageExtraction(
  liveDoc: Document,
  url: string,
  options: PageExtractorRunOptions = {}
): SourcePayload {
  let pageUrl: URL;
  try { pageUrl = new URL(url || liveDoc.URL || "https://example.com"); } catch { pageUrl = new URL("https://example.com"); }
  const baseline = options.baseline;
  const metaIndex = buildDocumentMetaIndex(liveDoc);
  const metadata = buildSourceMetadata(liveDoc, url, metaIndex);

  // Guard raw XML/SVG documents without <body> (BUG-EXT-11).
  if (!liveDoc.body) {
    if (baseline?.payload) return baseline.payload;
    const text = normWs(liveDoc.documentElement?.textContent ?? "");
    return {
      url,
      title: normWs(liveDoc.title ?? "") || pageUrl.hostname,
      ...metadata,
      sourceKind: "page-readable",
      text,
      sourceMarkdown: text,
      sourceText: text,
      capturedAt: Date.now()
    };
  }

  const prepared = prepareClonedDocument(liveDoc, pageUrl.href);
  const bodyTextLength = baseline?.bodyTextLength ?? measureBodyLength(liveDoc);

  // 1. Platform-specialized extraction (GitHub, Reddit, Discourse/Linux.do, X Thread, Steam, WeChat).
  const plat = extractPlatformEnhanced(prepared.doc, pageUrl, metaIndex, prepared.liveImageDimensions);
  if (plat) {
    const blocks = buildContentBlocksFromMarkdown(plat.markdownWithAnchors, {
      sourceEngine: "platform",
      defaultKind: plat.defaultBlockKind ?? "section"
    });
    const stampedImages = stampBlockIdsOnImages(blocks, plat.images);
    const visibleMarkdown = stripImageAnchors(plat.markdownWithAnchors);
    const diagnostics = buildDiagnostics({
      selectedRoot: plat.root,
      selectedTextLength: normWs(visibleMarkdown).length,
      bodyTextLength,
      candidateCount: 0,
      mergedBlockCount: 1,
      lowConfidence: false,
      extraFacts: [
        ...plat.facts,
        { label: "抽取引擎", value: `platform-${plat.root}` },
        ...(stampedImages.length ? [{ label: "候选图片", value: String(stampedImages.length) }] : []),
        ...(blocks.length > 1 ? [{ label: "语义分块", value: String(blocks.length) }] : [])
      ]
    });
    return {
      url,
      title: plat.title,
      ...metadata,
      sourceKind: "page-readable",
      text: visibleMarkdown,
      sourceMarkdown: visibleMarkdown,
      sourceText: mdToPlain(visibleMarkdown),
      ...(stampedImages.length ? { images: stampedImages } : {}),
      ...(blocks.length ? { contentBlocks: blocks } : {}),
      capturedAt: Date.now(),
      extractionDiagnostics: diagnostics
    };
  }

  // Short-circuit when baseline already adopted an authoritative JSON-LD schema.org articleBody
  // on a stub DOM page (BUG-EXT-09 & INV-EX-05: avoids unnecessary DOM parsing / innerHTML touches).
  const baselineText = baseline?.payload.sourceMarkdown ?? baseline?.payload.text ?? "";
  const baselineLen = countNonWs(baselineText);
  const baselineUsedSchema = Boolean(
    baseline?.payload.extractionDiagnostics?.stages[0]?.facts?.some((f) => f.value.includes("schema.org"))
  );
  if (baseline && baselineUsedSchema && baselineLen > 0 && bodyTextLength <= baselineLen) {
    return baseline.payload;
  }

  // 2. General pages: run Defuddle Core + Readability in parallel on clean cloned docs.
  const defuddleRes = runDefuddleCandidate(prepared.doc, pageUrl.href, prepared.liveImageDimensions);
  const readabilityRes = bodyTextLength <= 600_000
    ? runReadabilityCandidate(prepared.doc, pageUrl.href, prepared.liveImageDimensions)
    : undefined;

  // Decide winning primary engine + optional Readability/baseline missing supplements for Block-ID AI refinement.
  let chosenEngine: "defuddle" | "readability" | "baseline" = "baseline";
  let primaryMarkdown = baselineText;
  let primaryTitle = baseline?.payload.title || normWs(liveDoc.title ?? "") || pageUrl.hostname;
  let chosenImages: SourceImageCandidate[] = [];
  let selectedRoot = baseline?.selectedRoot ?? "body";
  let mergedBlockCount = baseline?.mergedBlockCount ?? 1;
  const extraFacts: SourceExtractionStageFact[] = [];
  const supplements: Array<{ text: string; sourceEngine: SourceContentBlock["sourceEngine"] }> = [];

  if (baselineUsedSchema && baselineLen > Math.max(defuddleRes?.plainLen ?? 0, readabilityRes?.plainLen ?? 0) * 1.2) {
    // Preserve JSON-LD schema.org authoritative body fallback (BUG-EXT-09).
    chosenEngine = "baseline";
    extraFacts.push({ label: "正文来源", value: "schema.org (JSON-LD)" });
  } else if (defuddleRes?.extractorType) {
    // Defuddle matched a dedicated site extractor (e.g. X Articles, Substack, Medium, Wikipedia, HackerNews, AI Chats).
    chosenEngine = "defuddle";
    primaryMarkdown = defuddleRes.markdownWithAnchors;
    primaryTitle = defuddleRes.title || primaryTitle;
    chosenImages = defuddleRes.images;
    selectedRoot = `defuddle:${defuddleRes.extractorType}`;
    extraFacts.push({ label: "站点提取器", value: defuddleRes.extractorType });
  } else if (baseline && baseline.lowConfidence && (defuddleRes?.plainLen ?? 0) < Math.max(200, bodyTextLength * 0.05) && (readabilityRes?.plainLen ?? 0) < Math.max(200, bodyTextLength * 0.05)) {
    // Preserve low-confidence chrome-only detection (extract-low-confidence.test.ts).
    chosenEngine = "baseline";
  } else if (baseline && baseline.mergedBlockCount >= 2 && baselineLen >= Math.max(defuddleRes?.plainLen ?? 0, readabilityRes?.plainLen ?? 0) * 0.9) {
    // Preserve multi-block sibling aggregation when it already captures >=90% of Defuddle/Readability.
    chosenEngine = "baseline";
    if (defuddleRes?.images.length) chosenImages = defuddleRes.images;
    else if (readabilityRes?.images.length) chosenImages = readabilityRes.images;
  } else if (defuddleRes && readabilityRes) {
    const readabilityClearlyFuller =
      readabilityRes.plainLen >= defuddleRes.plainLen * 1.25 &&
      readabilityRes.plainLen - defuddleRes.plainLen >= 180;
    if (readabilityClearlyFuller) {
      chosenEngine = "readability";
      primaryMarkdown = readabilityRes.markdownWithAnchors;
      if (!baseline?.payload.title || baseline.payload.title === pageUrl.hostname) {
        primaryTitle = readabilityRes.title || defuddleRes.title || primaryTitle;
      }
      chosenImages = readabilityRes.images.length ? readabilityRes.images : defuddleRes.images;
      selectedRoot = "readability";
      for (const extra of extractMissingSupplements(readabilityRes.markdownWithAnchors, defuddleRes.markdownWithAnchors)) {
        supplements.push({ text: extra, sourceEngine: "defuddle" });
      }
    } else {
      chosenEngine = "defuddle";
      primaryMarkdown = defuddleRes.markdownWithAnchors;
      if (!baseline?.payload.title || baseline.payload.title === pageUrl.hostname) {
        primaryTitle = defuddleRes.title || readabilityRes.title || primaryTitle;
      }
      chosenImages = defuddleRes.images.length ? defuddleRes.images : readabilityRes.images;
      selectedRoot = "defuddle";
      for (const extra of extractMissingSupplements(defuddleRes.markdownWithAnchors, readabilityRes.markdownWithAnchors)) {
        supplements.push({ text: extra, sourceEngine: "readability" });
      }
    }
  } else if (defuddleRes) {
    chosenEngine = "defuddle";
    primaryMarkdown = defuddleRes.markdownWithAnchors;
    if (!baseline?.payload.title || baseline.payload.title === pageUrl.hostname) {
      primaryTitle = defuddleRes.title || primaryTitle;
    }
    chosenImages = defuddleRes.images;
    selectedRoot = "defuddle";
  } else if (readabilityRes) {
    chosenEngine = "readability";
    primaryMarkdown = readabilityRes.markdownWithAnchors;
    if (!baseline?.payload.title || baseline.payload.title === pageUrl.hostname) {
      primaryTitle = readabilityRes.title || primaryTitle;
    }
    chosenImages = readabilityRes.images;
    selectedRoot = "readability";
  }

  // Defuddle strips the leading <h1> when it matches the document title; restore `# <title>`
  // when the original article contained an explicit h1 heading so structured Markdown keeps its H1.
  if (chosenEngine !== "baseline" && primaryTitle && primaryTitle !== pageUrl.hostname) {
    const trimmedPrimary = primaryMarkdown.trim();
    const firstLine = trimmedPrimary.split("\n")[0] ?? "";
    const baselineHasH1 = /^#\s+\S/u.test(baselineText.trim());
    const docH1 = normWs(prepared.doc.querySelector("h1")?.textContent ?? "");
    const titleToRestore = docH1 && !trimmedPrimary.includes(docH1)
      ? docH1
      : (baselineHasH1 && !firstLine.includes(primaryTitle) ? primaryTitle : "");
    if (titleToRestore && !/^#\s+/u.test(firstLine) && !trimmedPrimary.includes(titleToRestore)) {
      primaryMarkdown = normalizeConvertedMarkdown(`# ${titleToRestore}\n\n${trimmedPrimary}`);
    }
  }

  // Preserve open <dialog open> content when Defuddle/Readability focused narrowly on <article>/<main>.
  const openDialogs = Array.from(prepared.doc.querySelectorAll("section[data-ym-open-dialog='true']"));
  if (openDialogs.length > 0) {
    const existingPlain = stripImageAnchors(primaryMarkdown);
    const extraDialogParts: string[] = [];
    for (const dlg of openDialogs) {
      const dlgMd = elementToGfmMarkdown(dlg, pageUrl.href);
      const dlgPlain = normWs(stripImageAnchors(dlgMd));
      if (dlgPlain && !existingPlain.includes(dlgPlain)) extraDialogParts.push(dlgMd);
    }
    if (extraDialogParts.length > 0) {
      primaryMarkdown = normalizeConvertedMarkdown([primaryMarkdown, ...extraDialogParts].filter(Boolean).join("\n\n"));
    }
  }

  // If baseline captured substantial content missed by Defuddle/Readability (e.g. doc <aside> with >=2 paragraphs
  // per BUG-EXT-03, or shadow/card-list per BUG-EXT-05), prefer or supplement it so zero important content is dropped.
  const primaryNonWs = countNonWs(stripImageAnchors(primaryMarkdown));
  if (chosenEngine !== "baseline" && baselineLen > 0) {
    if (baselineLen >= primaryNonWs * 1.35 && baselineLen - primaryNonWs >= 120) {
      const missingFromBaseline = extractMissingSupplements(primaryMarkdown, baselineText, 60);
      if (missingFromBaseline.length > 0) {
        if (primaryNonWs < 100) {
          primaryMarkdown = baselineText;
          chosenEngine = "baseline";
          selectedRoot = baseline?.selectedRoot ?? selectedRoot;
          mergedBlockCount = baseline?.mergedBlockCount ?? mergedBlockCount;
        } else {
          for (const extra of missingFromBaseline.slice(0, 6)) {
            supplements.push({ text: extra, sourceEngine: "baseline" });
          }
        }
      }
    }
  }

  // Surface same-origin iframe / detached shadow-root sections as supplement blocks when Defuddle/Readability
  // focused narrowly on a sibling <main>/<article> container.
  const extraRegions = Array.from(prepared.doc.querySelectorAll("section[data-ym-iframe-source='true'], div[data-ym-shadow='true']"));
  if (extraRegions.length > 0) {
    const existingPlain = stripImageAnchors(primaryMarkdown);
    for (const region of extraRegions) {
      const regionMd = elementToGfmMarkdown(region, pageUrl.href);
      const regionPlain = normWs(stripImageAnchors(regionMd));
      if (regionPlain.length >= 24 && !existingPlain.includes(regionPlain)) {
        supplements.push({ text: regionMd, sourceEngine: "baseline" });
      }
    }
  }

  // Always retain CSR Dashboard SVG <text> extracted metrics (BUG-EXT-06).
  if (baseline?.isDashboard && baseline.dashboardSvgTexts.length > 0) {
    const existingPlain = stripImageAnchors(primaryMarkdown);
    const missingSvg = baseline.dashboardSvgTexts.filter((t) => !existingPlain.includes(t));
    if (missingSvg.length > 0) {
      primaryMarkdown = normalizeConvertedMarkdown([primaryMarkdown, ...missingSvg].filter(Boolean).join("\n\n"));
    }
  }

  const engineLabel =
    supplements.length > 0
      ? `${chosenEngine}+${Array.from(new Set(supplements.map((s) => s.sourceEngine))).join("+")}`
      : chosenEngine;

  const contentBlocks = buildContentBlocksFromMarkdown(primaryMarkdown, {
    sourceEngine: chosenEngine,
    supplements: supplements.slice(0, 8)
  });
  const stampedImages = stampBlockIdsOnImages(contentBlocks, chosenImages);

  // Merge non-duplicated supplements directly into fallback visible text only when primary is clearly under-captured;
  // otherwise keep supplements inside `contentBlocks` so Block-ID AI refinement decides which ones are true body content.
  const visibleMarkdown = stripImageAnchors(primaryMarkdown);
  const visibleLen = normWs(visibleMarkdown).length;
  const lowConfidence = Boolean(
    (baseline?.lowConfidence && visibleLen < Math.max(300, bodyTextLength * 0.05)) ||
    (bodyTextLength >= 1000 && visibleLen < bodyTextLength * 0.05 && /^body(?:[.#]|$)/u.test(selectedRoot))
  );

  extraFacts.push({ label: "抽取引擎", value: engineLabel });
  if (prepared.hadShadowDom) extraFacts.push({ label: "Shadow DOM", value: "已展开" });
  if (prepared.sameOriginIframeCount > 0) extraFacts.push({ label: "同源框架", value: String(prepared.sameOriginIframeCount) });
  if (stampedImages.length > 0) extraFacts.push({ label: "候选图片", value: String(stampedImages.length) });
  if (contentBlocks.length > 1) extraFacts.push({ label: "语义分块", value: String(contentBlocks.length) });
  if (supplements.length > 0) extraFacts.push({ label: "补充候选块", value: String(supplements.length) });

  const diagnostics = buildDiagnostics({
    selectedRoot,
    selectedTextLength: visibleLen,
    bodyTextLength,
    candidateCount: baseline?.candidateCount ?? 0,
    mergedBlockCount,
    lowConfidence,
    extraFacts,
    removedSummary: baseline?.removedSummary
  });

  return {
    url,
    title: primaryTitle,
    ...metadata,
    sourceKind: "page-readable",
    text: visibleMarkdown,
    sourceMarkdown: visibleMarkdown,
    sourceText: mdToPlain(visibleMarkdown),
    ...(stampedImages.length ? { images: stampedImages } : {}),
    ...(contentBlocks.length ? { contentBlocks } : {}),
    capturedAt: Date.now(),
    extractionDiagnostics: diagnostics
  };
}
