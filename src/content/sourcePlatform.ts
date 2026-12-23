type SourcePlatform = "youtube" | "bilibili" | "douyin" | "page";

export type SourcePageClassification = {
  platform: SourcePlatform;
  transcriptCandidate: boolean;
};

const hasDomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

export function classifySourcePage(pageUrl: string): SourcePageClassification {
  let url: URL;
  try { url = new URL(pageUrl); } catch { return { platform: "page", transcriptCandidate: false }; }
  const { hostname: host, pathname } = url;
  const parts = pathname.split("/").filter(Boolean);

  if (host === "youtu.be" || hasDomain(host, "youtube.com") || hasDomain(host, "youtube-nocookie.com")) {
    const isVideo = host === "youtu.be"
      ? Boolean(parts[0])
      : (pathname === "/watch" && Boolean(url.searchParams.get("v"))) || (["shorts", "embed", "live"].includes(parts[0] ?? "") && Boolean(parts[1]));
    return { platform: "youtube", transcriptCandidate: isVideo };
  }
  if (hasDomain(host, "bilibili.com")) {
    return { platform: "bilibili", transcriptCandidate: /^\/video\/(?:BV[^/?]+|av\d+)/iu.test(pathname) };
  }
  if (hasDomain(host, "douyin.com")) {
    const isDetail = host === "v.douyin.com"
      ? Boolean(parts[0])
      : url.searchParams.has("modal_id")
        || ((parts[0] === "video" || parts[0] === "note") && Boolean(parts[1]))
        || (parts[0] === "share" && (parts[1] === "video" || parts[1] === "note") && Boolean(parts[2]));
    return { platform: "douyin", transcriptCandidate: isDetail };
  }
  return { platform: "page", transcriptCandidate: false };
}
