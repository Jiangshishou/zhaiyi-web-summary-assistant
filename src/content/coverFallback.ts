export function bufferToDataUrl(bytes: ArrayBuffer, contentType?: string): string | undefined {
  if (!bytes || bytes.byteLength === 0) return undefined;
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!type.startsWith("image/")) return undefined;
  const view = new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  try { return `data:${type};base64,${btoa(binary)}`; }
  catch { return undefined; }
}

export async function resolveCoverDataUrl(
  url: string,
  fetchBinary: (target: string) => Promise<{ bytes: ArrayBuffer; contentType?: string }>
): Promise<string | undefined> {
  try {
    const { bytes, contentType } = await fetchBinary(url);
    return bufferToDataUrl(bytes, contentType);
  } catch {
    return undefined;
  }
}
