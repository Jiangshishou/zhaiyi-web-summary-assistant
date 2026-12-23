import { setTrustedInnerHTML } from "../content/trustedHtml";

export interface PreparedDocument {
  doc: Document;
  hadShadowDom: boolean;
  sameOriginIframeCount: number;
  removedClosedDialogs: number;
  liveImageDimensions: Map<string, { width: number; height: number }>;
}

const MAX_SHADOW_DEPTH = 6;
const MAX_IFRAMES = 6;
const MIN_IFRAME_TEXT_LEN = 120;

const INNER_NOISE_RE = /(?:^|[\s_-])(?:ad|ads|advert|advertisement|sponsor|sponsored|newsletter|recommend|recommended|recommendation|related|share-tools|share-buttons|social-share)(?:$|[\s_-])/iu;
const MENU_NOISE_RE = /(?:^|[\s_-])menu(?:$|[\s_-])/iu;
const COMMENT_NOISE_RE = /(?:^|[\s_-])(?:comment|comments)(?:$|[\s_-])/iu;
const HAS_DATE_RE = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{4}|\d{4}-\d{1,2}-\d{1,2}/iu;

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
 * Removes obvious non-content widgets (ads, sponsors, share bars, newsletters, comment sections,
 * social counters) inside a cloned body BEFORE Defuddle/Readability strip class/id attributes.
 * Strictly guards wrapper containers holding <main>/<article> or substantial prose (BUG-EXT-01/02/03).
 */
export function stripObviousClutterOnClone(body: Element, skipCommentRemoval: boolean): void {
  const nodes = Array.from(body.querySelectorAll("*"));
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const el = nodes[i];
    if (!el.parentNode || el === body) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === "main" || tag === "article" || tag === "pre" || tag === "code" || tag === "table") continue;
    if (el.id === "js_content" || el.classList.contains("rich_media_content")) continue;
    if (el.querySelector("main, article, [role='main'], #js_content, .rich_media_content")) continue;

    const cls = el.getAttribute("class") ?? "";
    const id = el.getAttribute("id") ?? "";
    const aria = (el.getAttribute("aria-label") ?? "").toLowerCase();
    const text = (el.textContent ?? "").replace(/\s+/gu, " ").trim();
    const pCount = el.getElementsByTagName("p").length;
    const hasMedia = el.querySelector("img, picture") !== null;

    const hitInnerNoise = INNER_NOISE_RE.test(cls) || INNER_NOISE_RE.test(id) || aria.includes("share") || aria.includes("分享");
    const hitMenuNoise = MENU_NOISE_RE.test(cls) || MENU_NOISE_RE.test(id);
    const hitCommentNoise = !skipCommentRemoval && (COMMENT_NOISE_RE.test(cls) || COMMENT_NOISE_RE.test(id));
    const hasHeading = el.querySelector("h1, h2, h3, h4, h5, h6") !== null;

    if (hitMenuNoise && pCount === 0 && !hasHeading && !hasMedia) {
      el.remove();
      continue;
    }
    if ((hitInnerNoise || hitMenuNoise || hitCommentNoise) && pCount < 2 && text.length <= 240 && !hasMedia) {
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

const isHiddenByInlineStyle = (el: Element): boolean => {
  const st = (el.getAttribute("style") ?? "").toLowerCase().replace(/\s+/gu, "");
  return st.includes("display:none") || st.includes("visibility:hidden");
};

const isClosedDialog = (el: Element): boolean =>
  el.tagName.toLowerCase() === "dialog" && !el.hasAttribute("open");

/**
 * Records natural/rendered dimensions of live images before cloning, because detached clones
 * have 0x0 bounding rects and may lose `naturalWidth` in some engines.
 */
function captureLiveImageDimensions(root: ParentNode, pageUrl: string): Map<string, { width: number; height: number }> {
  const dims = new Map<string, { width: number; height: number }>();
  const imgs = root.querySelectorAll("img");
  for (let i = 0; i < imgs.length; i += 1) {
    const img = imgs[i] as HTMLImageElement;
    const raw =
      img.currentSrc ||
      img.getAttribute("src") ||
      img.getAttribute("data-src") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-actualsrc") ||
      "";
    if (!raw) continue;
    let resolved = raw;
    try { resolved = new URL(raw, pageUrl).href; } catch { /* keep raw */ }
    const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : undefined;
    const width = Math.max(
      Number(img.naturalWidth) || 0,
      Math.round(rect?.width ?? 0),
      parseInt(img.getAttribute("width") ?? "0", 10) || 0
    );
    const height = Math.max(
      Number(img.naturalHeight) || 0,
      Math.round(rect?.height ?? 0),
      parseInt(img.getAttribute("height") ?? "0", 10) || 0
    );
    if (width > 0 || height > 0) {
      const prev = dims.get(resolved);
      if (!prev || width * height > prev.width * prev.height) dims.set(resolved, { width, height });
    }
  }
  return dims;
}

/**
 * Recursively flattens open Shadow DOM trees from `liveEl` into `cloneEl` without touching `liveEl`.
 */
function flattenShadowRecursive(liveEl: Element, cloneEl: Element, ownerDoc: Document, depth: number): boolean {
  if (depth > MAX_SHADOW_DEPTH) return false;
  let found = false;
  const shadow = (liveEl as Element & { shadowRoot?: ShadowRoot }).shadowRoot;
  if (shadow && shadow.childNodes.length > 0) {
    found = true;
    const html = shadow.innerHTML;
    if (html) {
      const tpl = ownerDoc.createElement("template");
      setTrustedInnerHTML(tpl, html);
      // Recurse into any nested open shadow roots inside this shadow tree.
      const liveShadowEls = Array.from(shadow.querySelectorAll("*"));
      const cloneShadowEls = Array.from(tpl.content.querySelectorAll("*"));
      if (liveShadowEls.length === cloneShadowEls.length) {
        for (let i = liveShadowEls.length - 1; i >= 0; i -= 1) {
          if ((liveShadowEls[i] as Element & { shadowRoot?: ShadowRoot }).shadowRoot?.childNodes.length) {
            flattenShadowRecursive(liveShadowEls[i], cloneShadowEls[i], ownerDoc, depth + 1);
          }
        }
      }
      // Preserve light DOM children (e.g. Reddit shreddit-post slotted content) alongside shadow content.
      const wrapper = ownerDoc.createElement("div");
      wrapper.setAttribute("data-ym-shadow", "true");
      wrapper.appendChild(tpl.content);
      if (cloneEl.tagName.includes("-")) {
        // Keep existing light DOM children so slotted post bodies/comments aren't dropped.
        const lightFrag = ownerDoc.createDocumentFragment();
        while (cloneEl.firstChild) lightFrag.appendChild(cloneEl.firstChild);
        const container = ownerDoc.createElement("div");
        for (const attr of Array.from(cloneEl.attributes)) {
          try { container.setAttribute(attr.name, attr.value); } catch { /* ignore invalid attr */ }
        }
        container.setAttribute("data-ym-custom-tag", cloneEl.tagName.toLowerCase());
        container.appendChild(wrapper);
        if (lightFrag.childNodes.length > 0) container.appendChild(lightFrag);
        cloneEl.parentNode?.replaceChild(container, cloneEl);
        return true;
      }
      cloneEl.appendChild(wrapper);
    }
  }

  const liveChildren = liveEl.children;
  const cloneChildren = cloneEl.children;
  if (liveChildren.length === cloneChildren.length) {
    for (let i = liveChildren.length - 1; i >= 0; i -= 1) {
      if (flattenShadowRecursive(liveChildren[i], cloneChildren[i], ownerDoc, depth + 1)) found = true;
    }
  }
  return found;
}

/**
 * Collects substantive content from accessible same-origin iframes (ignoring cross-origin/ad frames).
 */
function appendSameOriginIframes(liveDoc: Document, cloneDoc: Document): number {
  if (!cloneDoc.body) return 0;
  const iframes = liveDoc.querySelectorAll("iframe");
  let collected = 0;
  for (let i = 0; i < iframes.length && collected < MAX_IFRAMES; i += 1) {
    const frame = iframes[i] as HTMLIFrameElement;
    if (frame.hasAttribute("hidden") || frame.getAttribute("aria-hidden") === "true" || isHiddenByInlineStyle(frame)) continue;
    const src = (frame.getAttribute("src") ?? "").toLowerCase();
    if (/doubleclick|googlesyndication|adservice|recaptcha|turnstile|hcaptcha|analytics/u.test(src)) continue;
    try {
      const fDoc = frame.contentDocument;
      const fBody = fDoc?.body;
      if (!fBody) continue;
      const textLen = (fBody.textContent ?? "").replace(/\s+/gu, " ").trim().length;
      if (textLen < MIN_IFRAME_TEXT_LEN) continue;
      const sec = cloneDoc.createElement("section");
      sec.setAttribute("data-ym-iframe-source", "true");
      const imported = cloneDoc.importNode(fBody, true);
      while (imported.firstChild) sec.appendChild(imported.firstChild);
      cloneDoc.body.appendChild(sec);
      collected += 1;
    } catch {
      // Cross-origin iframe access is blocked by browser SOP; expected and safe to skip.
    }
  }
  return collected;
}

/**
 * Produces an isolated cloned Document ready for Defuddle / Readability while guaranteeing
 * INV-EX-01 (the live host Document is strictly byte-for-byte immutable).
 */
export function prepareClonedDocument(liveDoc: Document, pageUrl: string): PreparedDocument {
  const liveRoot = liveDoc.body ?? liveDoc.documentElement;
  const liveImageDimensions = liveRoot ? captureLiveImageDimensions(liveRoot, pageUrl) : new Map();

  // Build an isolated clone document. Using `cloneNode(true)` preserves head metadata & base structure.
  const cloneDoc = liveDoc.cloneNode(true) as Document;
  let hadShadowDom = false;
  if (liveDoc.body && cloneDoc.body) {
    try {
      hadShadowDom = flattenShadowRecursive(liveDoc.body, cloneDoc.body, cloneDoc, 0);
    } catch (error) {
      console.warn("[YouMind] page-extractor: shadow flatten skipped", error instanceof Error ? error.message : String(error));
    }
  }

  const sameOriginIframeCount = appendSameOriginIframes(liveDoc, cloneDoc);

  // Strip closed <dialog> (BUG-EXT-04), unwrap <dialog open> into a visible <section> so
  // Defuddle/Readability retain open modal text, and remove explicit inline display:none /
  // visibility:hidden (BUG-EXT-10) while keeping WeChat #js_content root intact.
  let removedClosedDialogs = 0;
  if (cloneDoc.body) {
    const dialogs = Array.from(cloneDoc.body.querySelectorAll("dialog"));
    for (const d of dialogs) {
      if (!d.hasAttribute("open")) {
        removedClosedDialogs += 1;
        d.remove();
      } else {
        const sec = cloneDoc.createElement("section");
        sec.setAttribute("data-ym-open-dialog", "true");
        while (d.firstChild) sec.appendChild(d.firstChild);
        d.parentNode?.replaceChild(sec, d);
      }
    }

    const styled = Array.from(cloneDoc.body.querySelectorAll("[style]"));
    for (const el of styled) {
      if (!el.parentNode || el.closest("pre, code")) continue;
      if (el.id === "js_content" || el.classList.contains("rich_media_content")) continue;
      if (isHiddenByInlineStyle(el)) el.remove();
    }
    // Also clean any closed dialogs placed inside <head> (edge fixture).
    if (cloneDoc.head) {
      for (const el of Array.from(cloneDoc.head.querySelectorAll("dialog"))) {
        if (isClosedDialog(el)) el.remove();
      }
    }
    // Skip comment-class stripping on forum/discussion hosts where comments ARE primary content.
    let skipCommentRemoval = false;
    try {
      const host = new URL(pageUrl).hostname.toLowerCase();
      skipCommentRemoval =
        host === "github.com" || host.endsWith(".github.com") ||
        host === "reddit.com" || host.endsWith(".reddit.com") ||
        host === "linux.do" || host.endsWith(".linux.do") ||
        host === "news.ycombinator.com" ||
        Boolean(cloneDoc.querySelector(".topic-post .cooked, article[id^='post_'] .cooked, shreddit-comment"));
    } catch { /* ignore */ }
    stripObviousClutterOnClone(cloneDoc.body, skipCommentRemoval);
  }

  return { doc: cloneDoc, hadShadowDom, sameOriginIframeCount, removedClosedDialogs, liveImageDimensions };
}
