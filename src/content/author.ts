export type AuthorLookupContext = { hostname?: string; isDiscourse?: boolean; metaAuthor?: string; metaArticleAuthor?: string };

const HOST_SELECTORS: Array<[string, string[]]> = [
  ["youtube.com", ["ytd-video-owner-renderer #channel-name a", "#owner #channel-name a", "#upload-info #channel-name a", "link[itemprop='name']"]],
  ["bilibili.com", ["#v_upinfo .up-name", "#v_upinfo .username", ".up-info-container .up-name", ".up-name", "meta[name='author']"]],
  ["douyin.com", ["[data-e2e='user-title']", "[data-e2e='video-author-name']", "[class*='author'] [class*='name']"]]
];
const DISCOURSE_SELECTORS = [
  "article[id='post_1'] .topic-meta-data .names .full-name", "article[id='post_1'] .topic-meta-data .names .first", "article[id='post_1'] [data-user-card]",
  ".topic-post .topic-meta-data .names .full-name", ".topic-post .topic-meta-data .names .first", ".topic-post [data-user-card]"
];

export function extractGitHubOwner(pageUrl: string): string | undefined {
  try {
    const [, owner, repo] = new URL(pageUrl).pathname.split("/");
    return owner && repo ? owner : undefined;
  } catch { return undefined; }
}

export function findAuthorName(doc: Document, pageUrl: string, context?: AuthorLookupContext): string | undefined {
  let hostname = context?.hostname;
  if (hostname === undefined) { try { hostname = new URL(pageUrl).hostname; } catch { hostname = ""; } }
  if (hostname === "github.com") return extractGitHubOwner(pageUrl);
  for (const [host, selectors] of HOST_SELECTORS) if (hostname.includes(host)) return firstText(doc, selectors);
  if (/(^|\.)(x|twitter)\.com$/.test(hostname)) {
    const direct = firstText(doc, ["article [data-testid='User-Name'] a[role='link'] span span", "article [data-testid='User-Name'] span"]);
    if (direct && !direct.startsWith("@")) return direct;
    const block = normalizeAuthorText(doc.querySelector("article [data-testid='User-Name']")?.textContent ?? "");
    return block ? normalizeAuthorText(block.split("@")[0]?.trim() || block) : undefined;
  }
  if (context?.isDiscourse ?? isDiscourseTopicHost(hostname, doc)) return firstText(doc, DISCOURSE_SELECTORS);
  return findGenericAuthorName(doc, context);
}

function findGenericAuthorName(doc: Document, context?: AuthorLookupContext): string | undefined {
  let metaFound = context ? (normalizeAuthorText(context.metaAuthor ?? "") ?? normalizeAuthorText(context.metaArticleAuthor ?? "")) : undefined;
  if (!context) {
    let articleAuthor = "";
    for (const meta of Array.from(doc.getElementsByTagName("meta"))) {
      if (meta.getAttribute("name") === "author") { const t = normalizeAuthorText(meta.content || ""); if (t) return t; }
      else if (!articleAuthor && meta.getAttribute("property") === "article:author") articleAuthor = meta.content || "";
    }
    metaFound = normalizeAuthorText(articleAuthor);
  }
  if (metaFound) return metaFound;
  const root = doc.body ?? doc.documentElement;
  if (!root) return undefined;
  let clsAuthor: string | undefined, clsAuthorName: string | undefined;
  const walker = doc.createTreeWalker(root, 1);
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    if (node.tagName === "A" && node.getAttribute("rel") === "author") {
      const text = normalizeAuthorText(node.textContent ?? "");
      if (text) return text;
    }
    const cls = node.getAttribute("class");
    if (!cls) continue;
    if (!clsAuthor && cls.split(/\s+/).includes("author")) clsAuthor = normalizeAuthorText(node.textContent ?? "");
    if (!clsAuthorName && cls.includes("author-name")) clsAuthorName = normalizeAuthorText(node.textContent ?? "");
  }
  return clsAuthor ?? clsAuthorName;
}

export function isDiscourseTopicHost(hostname: string, doc: Document, hasDiscourseGenerator?: boolean): boolean {
  if (hostname === "linux.do" || hostname.endsWith(".linux.do") || hasDiscourseGenerator === true) return true;
  if (hasDiscourseGenerator === undefined) {
    for (const meta of Array.from(doc.getElementsByTagName("meta"))) {
      if (meta.getAttribute("name") === "generator" && (meta.getAttribute("content") ?? "").includes("Discourse")) return true;
    }
  }
  return Array.from(doc.getElementsByTagName("article")).some((a) => a.id.startsWith("post_") && Boolean(a.querySelector(".topic-meta-data")));
}

function firstText(doc: Document, selectors: string[]): string | undefined {
  for (const selector of selectors) {
    const node = doc.querySelector(selector);
    if (!node) continue;
    const raw = node instanceof HTMLMetaElement ? (node.content || "")
      : node instanceof HTMLLinkElement ? (node.getAttribute("title") || node.getAttribute("content") || "")
      : (node.textContent ?? "");
    const text = normalizeAuthorText(raw);
    if (text) return text;
  }
  return undefined;
}

function normalizeAuthorText(value: string): string | undefined {
  const text = value.replace(/\s+/g, " ").replace(/^作者[:：]\s*/u, "").trim();
  return text && text.length <= 80 ? text : undefined;
}
