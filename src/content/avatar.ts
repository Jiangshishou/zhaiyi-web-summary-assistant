import { extractGitHubOwner, isDiscourseTopicHost, type AuthorLookupContext } from "./author";
import { cssEscape } from "./panelDom";

const SIMPLE_AVATAR_HOSTS: Array<[string, string]> = [
  ["bilibili.com", ".up-avatar img, .up-avatar-wrap img, #v_upinfo .up-avatar img"],
  ["youtube.com", "#owner #avatar img, ytd-video-owner-renderer #avatar img"],
  ["mp.weixin.qq.com", "#js_profile_qrcode img, .profile_avatar img"],
  ["zhihu.com", ".AuthorInfo-avatar img, .Avatar img"]
];
const REDDIT_ICON_SEL = "img[slot='subredditIcon'], [slot='subredditIcon'] img, img[slot='communityIcon'], [slot='communityIcon'] img, shreddit-subreddit-icon img, [data-testid='subreddit-icon'] img";

export function findAuthorAvatar(doc: Document, pageUrl: string, context?: Pick<AuthorLookupContext, "hostname" | "isDiscourse">): string | undefined {
  let hostname = context?.hostname;
  if (hostname === undefined) { try { hostname = new URL(pageUrl).hostname; } catch { return undefined; } }
  if (hostname === "github.com") {
    const owner = extractGitHubOwner(pageUrl);
    if (!owner) return undefined;
    const avatar = doc.querySelector<HTMLImageElement>(`a[href="${cssEscape(`/${owner}`)}"] img.avatar`)?.src
      || doc.querySelector<HTMLImageElement>(`a[data-hovercard-url="${cssEscape(`/users/${owner}/hovercard`)}"] img.avatar`)?.src
      || doc.querySelector<HTMLImageElement>(".AppHeader-context-item img.avatar")?.src;
    return sanitizeImageUrl(avatar, pageUrl) || `https://github.com/${encodeURIComponent(owner)}.png?size=80`;
  }
  if (hostname === "reddit.com" || hostname.endsWith(".reddit.com")) { const a = findRedditCommunityIcon(doc, pageUrl); if (a) return a; }
  if (hostname.includes("twitter.com") || hostname.includes("x.com")) {
    return sanitizeImageUrl(doc.querySelector<HTMLImageElement>("article img[src*='/profile_images/']")?.src || doc.querySelector<HTMLImageElement>("[data-testid='Tweet-User-Avatar'] img")?.src, pageUrl);
  }
  for (const [host, selector] of SIMPLE_AVATAR_HOSTS) if (hostname.includes(host)) return sanitizeImageUrl(doc.querySelector<HTMLImageElement>(selector)?.src, pageUrl);
  if (context?.isDiscourse ?? isDiscourseTopicHost(hostname, doc)) {
    return sanitizeImageUrl(doc.querySelector<HTMLImageElement>("article[id='post_1'] .topic-avatar img.avatar, article[id='post_1'] .topic-avatar img, .topic-post .topic-avatar img.avatar, .topic-post .topic-avatar img")?.src, pageUrl);
  }
  return undefined;
}

function findRedditCommunityIcon(doc: Document, pageUrl: string): string | undefined {
  let subreddit: string | undefined;
  try {
    const raw = new URL(pageUrl).pathname.match(/^\/r\/([^/]+)/i)?.[1];
    if (raw) { try { subreddit = `r/${decodeURIComponent(raw)}`; } catch { subreddit = `r/${raw}`; } }
  } catch { /* ignore */ }
  subreddit ??= normalizeSubreddit(doc.querySelector("shreddit-post")?.getAttribute("subreddit-prefixed-name"));
  if (!subreddit) return undefined;
  const matchingPost = Array.from(doc.querySelectorAll("shreddit-post")).find((p) => normalizeSubreddit(p.getAttribute("subreddit-prefixed-name")) === subreddit);
  if (matchingPost) {
    for (const attr of ["subreddit-icon", "subredditIcon", "community-icon", "communityIcon", "icon"]) {
      const url = sanitizeImageUrl(matchingPost.getAttribute(attr), pageUrl);
      if (url) return url;
    }
    const postIcon = sanitizeImageUrl(matchingPost.querySelector<HTMLImageElement>(REDDIT_ICON_SEL)?.src, pageUrl);
    if (postIcon) return postIcon;
  }
  const direct = sanitizeImageUrl(doc.querySelector<HTMLImageElement>(REDDIT_ICON_SEL)?.src, pageUrl);
  if (direct) return direct;
  const subLower = subreddit.toLowerCase(), subName = subLower.slice(2);
  const found = Array.from(doc.querySelectorAll<HTMLImageElement>("img")).find((img) => {
    const label = [img.alt, img.getAttribute("aria-label"), img.getAttribute("title"), img.closest("a")?.getAttribute("href"), img.closest("[aria-label]")?.getAttribute("aria-label")].join(" ").toLowerCase();
    return label.includes(subLower) || (label.includes(subName) && label.includes("icon"));
  });
  return sanitizeImageUrl(found?.src, pageUrl);
}

function normalizeSubreddit(value: string | null | undefined): string | undefined {
  const text = value?.trim().replace(/^\/+/, "");
  const name = text?.match(/^r\/([^/\s]+)/i)?.[1] ?? text?.match(/^([^/\s]+)$/)?.[1];
  return name ? `r/${name}` : undefined;
}

function sanitizeImageUrl(value: string | null | undefined, baseUrl: string): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  try { const u = new URL(text, baseUrl); return u.protocol === "http:" || u.protocol === "https:" ? u.href : undefined; } catch { return undefined; }
}
