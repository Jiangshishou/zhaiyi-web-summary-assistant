import type { SourceImageCandidate } from "../shared/types";
import type { CompletionImageInput } from "./summarizer";

export interface ImageFetchSummary {
  images: CompletionImageInput[];
  attempted: number;
  failed: number;
}

const MAX_IMAGES_TO_FETCH = 5;
const FETCH_CONCURRENCY = 3;
const FETCH_TIMEOUT_MS = 8_000;
const MAX_RAW_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_REGULAR_EDGE = 1600;
const MAX_TALL_EDGE = 2800;

const ALLOWED_MIME_RE = /^image\/(png|jpe?g|webp|gif|bmp)$/iu;

function normalizeMime(raw: string | null | undefined, url: string): string | undefined {
  const cleaned = (raw ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (ALLOWED_MIME_RE.test(cleaned)) return cleaned === "image/jpg" ? "image/jpeg" : cleaned;
  const lowerUrl = url.toLowerCase();
  if (/\.png(?:[?#]|$)/u.test(lowerUrl)) return "image/png";
  if (/\.jpe?g(?:[?#]|$)/u.test(lowerUrl)) return "image/jpeg";
  if (/\.webp(?:[?#]|$)/u.test(lowerUrl)) return "image/webp";
  if (/\.gif(?:[?#]|$)/u.test(lowerUrl)) return "image/gif";
  if (/\.bmp(?:[?#]|$)/u.test(lowerUrl)) return "image/bmp";
  return undefined;
}

function extForMime(mime: string): string {
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  if (mime === "image/bmp") return ".bmp";
  return ".png";
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function decodeDataUrl(dataUrl: string): { mimeType: string; bytes: Uint8Array } | undefined {
  const m = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp|gif|bmp));base64,([A-Za-z0-9+/=\s]+)$/iu);
  if (!m) return undefined;
  const mimeType = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  try {
    const bin = atob(m[2].replace(/\s+/gu, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_RAW_IMAGE_BYTES) return undefined;
    return { mimeType, bytes };
  } catch {
    return undefined;
  }
}

/**
 * Downscales oversized screenshots inside the MV3 service worker via native `createImageBitmap`
 * + `OffscreenCanvas` (no `offscreen` document permission needed) while keeping long vertical
 * forum screenshots sharp enough for text recognition.
 */
async function resizeIfOversized(
  bytes: Uint8Array,
  mimeType: string
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (
    mimeType === "image/gif" ||
    typeof createImageBitmap !== "function" ||
    typeof OffscreenCanvas !== "function"
  ) {
    return { bytes, mimeType };
  }
  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], { type: mimeType });
    const bitmap = await createImageBitmap(blob);
    try {
      const { width, height } = bitmap;
      if (width <= 0 || height <= 0) return { bytes, mimeType };
      const isTallScreenshot = height / width >= 1.8;
      const maxEdge = isTallScreenshot ? MAX_TALL_EDGE : MAX_REGULAR_EDGE;
      const longest = Math.max(width, height);
      if (longest <= maxEdge && bytes.byteLength <= 1_500_000) return { bytes, mimeType };
      const scale = Math.min(1, maxEdge / longest);
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = new OffscreenCanvas(targetW, targetH);
      const ctx = canvas.getContext("2d");
      if (!ctx) return { bytes, mimeType };
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      const outMime = mimeType === "image/png" && bytes.byteLength <= 2_000_000 ? "image/png" : "image/jpeg";
      const outBlob = await canvas.convertToBlob({ type: outMime, ...(outMime === "image/jpeg" ? { quality: 0.88 } : {}) });
      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      if (outBytes.byteLength > 0 && outBytes.byteLength < bytes.byteLength) {
        return { bytes: outBytes, mimeType: outMime };
      }
      return { bytes, mimeType };
    } finally {
      bitmap.close();
    }
  } catch {
    return { bytes, mimeType };
  }
}

async function fetchOneImage(
  candidate: SourceImageCandidate,
  fetchImpl: typeof fetch
): Promise<CompletionImageInput | undefined> {
  if (candidate.url.startsWith("data:")) {
    const decoded = decodeDataUrl(candidate.url);
    if (!decoded) return undefined;
    const prepared = await resizeIfOversized(decoded.bytes, decoded.mimeType);
    return {
      id: candidate.id,
      mimeType: prepared.mimeType,
      bytes: prepared.bytes,
      base64: bytesToBase64(prepared.bytes),
      fileName: `${candidate.id}${extForMime(prepared.mimeType)}`
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate.url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;

  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : undefined;
  try {
    const res = await fetchImpl(candidate.url, {
      credentials: "include",
      ...(controller ? { signal: controller.signal } : {})
    });
    if (!res.ok) {
      console.warn("[YouMind] image-ocr: fetch failed", { id: candidate.id, status: res.status, host: parsed.hostname });
      return undefined;
    }
    const contentType = res.headers.get("content-type");
    // Reject HTML/JSON/text error pages masquerading as image URLs (BUG-PNL-06).
    if (contentType && !contentType.toLowerCase().startsWith("image/")) {
      console.warn("[YouMind] image-ocr: non-image content-type skipped", { id: candidate.id, contentType });
      return undefined;
    }
    const mime = normalizeMime(contentType, candidate.url);
    if (!mime) {
      console.warn("[YouMind] image-ocr: unsupported image format skipped", { id: candidate.id, contentType });
      return undefined;
    }
    const rawBuf = await res.arrayBuffer();
    if (rawBuf.byteLength === 0 || rawBuf.byteLength > MAX_RAW_IMAGE_BYTES) {
      console.warn("[YouMind] image-ocr: image size out of bounds", { id: candidate.id, bytes: rawBuf.byteLength });
      return undefined;
    }
    const prepared = await resizeIfOversized(new Uint8Array(rawBuf), mime);
    return {
      id: candidate.id,
      mimeType: prepared.mimeType,
      bytes: prepared.bytes,
      base64: bytesToBase64(prepared.bytes),
      fileName: `${candidate.id}${extForMime(prepared.mimeType)}`
    };
  } catch (error) {
    console.warn("[YouMind] image-ocr: fetch error", {
      id: candidate.id,
      host: parsed.hostname,
      reason: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function fetchAndPrepareImages(
  candidates: SourceImageCandidate[] | undefined,
  fetchImpl: typeof fetch = fetch
): Promise<ImageFetchSummary> {
  if (!candidates?.length) return { images: [], attempted: 0, failed: 0 };
  const batch = candidates.slice(0, MAX_IMAGES_TO_FETCH);
  const results: Array<CompletionImageInput | undefined> = new Array(batch.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < batch.length) {
      const idx = cursor++;
      results[idx] = await fetchOneImage(batch[idx], fetchImpl);
    }
  };
  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, batch.length) }, worker));

  const images: CompletionImageInput[] = [];
  let totalBytes = 0;
  let failed = 0;
  for (const item of results) {
    if (!item) { failed += 1; continue; }
    if (totalBytes + item.bytes.byteLength > MAX_TOTAL_IMAGE_BYTES) { failed += 1; continue; }
    totalBytes += item.bytes.byteLength;
    images.push(item);
  }
  return { images, attempted: batch.length, failed };
}
