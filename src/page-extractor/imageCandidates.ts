import type { SourceImageCandidate } from "../shared/types";

export const MAX_IMAGE_CANDIDATES = 5;

const NOISE_URL_RE = /(?:^|[/._-])(?:avatar|avatars|emoji|emojis|twemoji|smiley|smileys|emoticon|badge|badges|favicon|icon|icons|logo|logos|sprite|spacer|pixel|tracker|tracking|beacon|blank|placeholder|spinner|loading|profile_images|user_avatar|letter_avatar_proxy|reactions?)(?:$|[/._-])/iu;
const NOISE_CLS_ALT_RE = /\b(?:avatar|emoji|smiley|icon|badge|logo|spinner|tracking|reaction|flair|site-icon|author-avatar|user-avatar)\b/iu;
const TRACKING_HOST_RE = /(?:doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|facebook\.com\/tr|bat\.bing\.com|hm\.baidu\.com|cnzz\.com)/iu;

const parsePx = (raw: string | null): number => {
  if (!raw) return 0;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith("%")) return 0;
  const n = parseFloat(trimmed);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

const largestFromSrcset = (srcset: string | null): string => {
  if (!srcset) return "";
  let bestUrl = "";
  let bestScore = -1;
  for (const part of srcset.split(",")) {
    const tokens = part.trim().split(/\s+/u);
    const url = tokens[0];
    if (!url) continue;
    const desc = tokens[1] ?? "";
    let score = 1;
    if (desc.endsWith("w")) score = parseFloat(desc) || 1;
    else if (desc.endsWith("x")) score = (parseFloat(desc) || 1) * 1000;
    if (score > bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }
  return bestUrl;
};

function resolveBestImageUrl(img: Element, pageUrl: string): string | undefined {
  // Discourse / Linux.do wraps uploaded screenshots in `<a class="lightbox" href="...original...">`.
  const lightboxLink = img.closest("a.lightbox[href], a[data-download-href]");
  const lightboxHref = lightboxLink?.getAttribute("href") || lightboxLink?.getAttribute("data-download-href") || "";
  const candidates = [
    lightboxHref && /\.(?:png|jpe?g|webp|gif|bmp)(?:[?#]|$)/iu.test(lightboxHref) ? lightboxHref : "",
    img.getAttribute("data-original"),
    img.getAttribute("data-actualsrc"),
    img.getAttribute("data-src"),
    img.getAttribute("data-lazy-src"),
    largestFromSrcset(img.getAttribute("srcset") ?? img.getAttribute("data-srcset")),
    img.getAttribute("src")
  ];

  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    if (/^(?:javascript:|data:image\/svg\+xml|blob:)/iu.test(trimmed)) continue;
    if (trimmed.startsWith("data:image/")) {
      // Allow substantial inline raster screenshots only (skip tiny 1x1 placeholders).
      if (trimmed.length >= 1024) return trimmed;
      continue;
    }
    try {
      const parsed = new URL(trimmed, pageUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (TRACKING_HOST_RE.test(parsed.hostname + parsed.pathname)) continue;
      return parsed.href;
    } catch {
      continue;
    }
  }
  return undefined;
}

function canonicalDedupeKey(url: string): string {
  if (url.startsWith("data:")) return url.slice(0, 128);
  try {
    const u = new URL(url);
    // Normalize X/Twitter media sizing params (`name=small` vs `name=large`) so the same image isn't duplicated.
    if (u.hostname.includes("twimg.com")) {
      u.searchParams.delete("name");
    }
    return `${u.origin}${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

function upgradeImageUrlForOcr(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "pbs.twimg.com" && u.pathname.startsWith("/media/")) {
      u.searchParams.set("name", "large");
      return u.href;
    }
    return url;
  } catch {
    return url;
  }
}

function isLikelyContentImage(
  img: Element,
  url: string,
  width: number,
  height: number
): boolean {
  if (img.getAttribute("aria-hidden") === "true" || img.getAttribute("role") === "presentation") return false;
  if (img.closest("nav, footer, header .avatar, .topic-avatar, .poster-avatar, .avatar-wrapper, .emoji-picker, .reactions")) return false;

  const cls = img.getAttribute("class") ?? "";
  const alt = img.getAttribute("alt") ?? "";
  const title = img.getAttribute("title") ?? "";
  if (NOISE_CLS_ALT_RE.test(cls)) return false;
  if (!url.startsWith("data:") && NOISE_URL_RE.test(url)) return false;
  if (/\.svg(?:[?#]|$)/iu.test(url)) return false;
  if (alt && /^:[\w+-]+:$/u.test(alt.trim())) return false; // Discourse / Slack emoji shortcode alt like :joy:

  // Explicit small dimensions indicate icons/avatars/spacers.
  if (width > 0 && height > 0) {
    const isWideTextBanner = width >= 260 && height >= 44;
    if (!isWideTextBanner && (width < 140 || height < 80)) return false;
    // Extreme thin decorative separator bars.
    if (width / height > 12 || height / width > 12) return false;
  } else if (width > 0 && width < 140) {
    return false;
  } else if (height > 0 && height < 44) {
    return false;
  }

  // Skip images whose alt explicitly marks decorative chrome.
  if (NOISE_CLS_ALT_RE.test(alt) && !title && width < 300) return false;
  return true;
}

/**
 * Scans extracted content DOM (cloned / standardized HTML), selects up to MAX_IMAGE_CANDIDATES
 * high-value content images (forum screenshots, code/error captures, charts), stamps
 * `data-ym-img-id` on matching elements so Markdown conversion preserves exact anchor positions,
 * and returns the metadata list.
 */
export function selectAndStampContentImages(
  root: ParentNode,
  pageUrl: string,
  liveDimensions: Map<string, { width: number; height: number }>,
  maxCount = MAX_IMAGE_CANDIDATES
): SourceImageCandidate[] {
  const imgs = Array.from(root.querySelectorAll("img"));
  if (!imgs.length) return [];

  const seen = new Set<string>();
  const picked: SourceImageCandidate[] = [];

  for (const img of imgs) {
    if (picked.length >= maxCount) break;
    const rawUrl = resolveBestImageUrl(img, pageUrl);
    if (!rawUrl) continue;

    const attrW = parsePx(img.getAttribute("width"));
    const attrH = parsePx(img.getAttribute("height"));
    const live = liveDimensions.get(rawUrl) ?? liveDimensions.get(img.getAttribute("src") ?? "");
    const width = Math.max(live?.width ?? 0, attrW);
    const height = Math.max(live?.height ?? 0, attrH);

    if (!isLikelyContentImage(img, rawUrl, width, height)) continue;

    const dedupeKey = canonicalDedupeKey(rawUrl);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const id = `img-${picked.length + 1}`;
    const finalUrl = upgradeImageUrlForOcr(rawUrl);
    const alt = (img.getAttribute("alt") ?? "").replace(/\s+/gu, " ").trim();
    img.setAttribute("data-ym-img-id", id);

    picked.push({
      id,
      url: finalUrl,
      ...(alt ? { alt: alt.slice(0, 120) } : {}),
      ...(width > 0 ? { width } : {}),
      ...(height > 0 ? { height } : {})
    });
  }

  return picked;
}
