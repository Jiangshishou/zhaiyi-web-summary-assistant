export async function fetchSourceBinary(url: string): Promise<{ url: string; bytes: ArrayBuffer; contentType?: string }> {
  const { protocol } = new URL(url);
  if (protocol !== "http:" && protocol !== "https:") throw new Error("只支持读取 HTTP/HTTPS 来源。");
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`来源读取失败：HTTP ${res.status}`);
  return { url: res.url || url, bytes: await res.arrayBuffer(), contentType: res.headers.get("content-type") ?? undefined };
}
