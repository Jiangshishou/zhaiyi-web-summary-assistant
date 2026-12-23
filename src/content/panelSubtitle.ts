import { buildMarkdownFilename } from "./panelSummary";
import type { PageCache, SubtitleTranslationTarget, TranslatedSubtitleSegment } from "../shared/types";

const PAD2 = Array.from({ length: 60 }, (_, n) => (n < 10 ? `0${n}` : String(n)));
export const buildSrtFilename = (title = "字幕"): string => buildMarkdownFilename(title).replace(/\.md$/u, ".srt");
export const isSubtitleTranslationTarget = (v: string): v is SubtitleTranslationTarget => v === "zh-Hans" || v === "en";
export const isTranscriptSource = (k: PageCache["source"]["sourceKind"]): boolean => k === "youtube-transcript" || k === "bilibili-transcript" || k === "douyin-visible";
export const getSubtitleTranslationTarget = (segments: Array<{ text: string }>): SubtitleTranslationTarget => getSubtitleSourceLanguage(segments) === "zh-Hans" ? "en" : "zh-Hans";
export const getSubtitleTranslationTargets = (segments: Array<{ text: string }>): SubtitleTranslationTarget[] => [getSubtitleTranslationTarget(segments)];

export function formatSubtitlePlainText(segments: PageCache["source"]["segments"] | undefined, translated?: TranslatedSubtitleSegment[]): string {
  if (!segments?.length) return "";
  const out = new Array<string>(segments.length);
  for (let i = 0; i < segments.length; i += 1) out[i] = `[${formatTimestamp(segments[i].start)}] ${translated?.[i]?.translatedText?.trim() || segments[i].text}`;
  return out.join("\n");
}

export function formatSubtitleSrt(segments: PageCache["source"]["segments"] | undefined, translated?: TranslatedSubtitleSegment[]): string {
  if (!segments?.length) return "";
  const out = new Array<string>(segments.length);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i], next = segments[i + 1], start = Number.isFinite(seg.start) && seg.start > 0 ? seg.start : 0;
    const end = Number.isFinite(seg.end) && seg.end > start ? seg.end : next && Number.isFinite(next.start) && next.start > start ? next.start : start + 2;
    out[i] = `${i + 1}\n${fmtSrt(start)} --> ${fmtSrt(end)}\n${translated?.[i]?.translatedText?.trim() || seg.text}`;
  }
  return out.join("\n\n");
}

const fmtSrt = (sec: number): string => { const safe = Number.isFinite(sec) && sec > 0 ? sec : 0, w = Math.floor(safe), h = Math.floor(w / 3600), m = Math.floor((w % 3600) / 60), s = w % 60, ms = Math.floor((safe - w) * 1000); return `${h < 60 ? PAD2[h] : h}:${PAD2[m]}:${PAD2[s]},${ms < 10 ? `00${ms}` : ms < 100 ? `0${ms}` : ms}`; };

export function getSubtitleSourceLanguage(segments: Array<{ text: string }>): SubtitleTranslationTarget {
  let scanned = 0, zh = 0, latin = 0;
  for (let i = 0; i < segments.length && scanned < 1200; i += 1) {
    const t = segments[i].text, lim = Math.min(t.length, 1200 - scanned);
    for (let j = 0; j < lim; j += 1) { const c = t.charCodeAt(j); if (c >= 0x3400 && c <= 0x9fff) zh += 1; else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) latin += 1; }
    scanned += lim + 1;
  }
  return zh > 0 && zh >= latin ? "zh-Hans" : "en";
}

export const formatTimestamp = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const t = Math.floor(seconds), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h > 0 ? `${h}:${PAD2[m]}:${PAD2[s]}` : `${m}:${PAD2[s]}`;
};
