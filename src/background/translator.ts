import type { CompletionProvider } from "./summarizer";
import { parseModelJson } from "./modelJson";
import { isRecord } from "../shared/jsonRead";
import type { ProviderConfig, SubtitleSegment, SubtitleTranslationTarget, TranslatedSubtitleSegment } from "../shared/types";

const MAX_BATCH_SEGMENTS = 80;
const MAX_BATCH_CHARS = 7000;
const ARRAY_KEYS = ["translations", "subtitles", "translatedSubtitles", "translated_subtitles", "items", "rows"];
const MAP_KEYS = ["translations", "subtitles", "translatedSubtitles", "translated_subtitles"];
const TEXT_KEYS = ["text", "translation", "translated", "translatedText", "translated_text", "targetText", "target_text", "target", "content", "value"];
const TRANSLATE_SYSTEM = "你是字幕翻译助手。\n只翻译 text 字段，保留 index 顺序和数量。\n不要总结，不要改写时间，不要输出 Markdown。\n必须输出严格 JSON：{\"translations\":[{\"index\":0,\"text\":\"...\"}]}。";

export async function translateSubtitles(
  provider: CompletionProvider, config: ProviderConfig, sourceTitle: string,
  segments: SubtitleSegment[], targetLanguage: SubtitleTranslationTarget
): Promise<{ segments: TranslatedSubtitleSegment[]; targetLanguage: SubtitleTranslationTarget }> {
  const translated: TranslatedSubtitleSegment[] = segments.map((s) => ({ ...s, translatedText: s.text }));
  const items = segments.map((segment, index) => ({ index, segment })).filter((x) => x.segment.text.trim());
  const batches: Array<typeof items> = [];
  let cur: typeof items = [], curChars = 0;
  for (const item of items) {
    const n = item.segment.text.length;
    if (cur.length && (cur.length >= MAX_BATCH_SEGMENTS || curChars + n > MAX_BATCH_CHARS)) { batches.push(cur); cur = []; curChars = 0; }
    cur.push(item); curChars += n;
  }
  if (cur.length) batches.push(cur);

  const targetLabel = targetLanguage === "zh-Hans" ? "简体中文" : "English";
  for (const batch of batches) {
    const raw = await provider.complete(config, {
      system: TRANSLATE_SYSTEM,
      user: `请把以下字幕翻译为${targetLabel}。\n\n标题：${sourceTitle}\n\n字幕 JSON：\n${JSON.stringify({ subtitles: batch.map((i) => ({ index: i.index, text: i.segment.text })) })}`,
      expectJson: true
    });
    const parsed = parseModelJson(raw, { prefer: (v) => readTranslationRows(v).length > 0, errorPrefix: "模型返回的字幕翻译 JSON 无法解析" });
    const rows = readTranslationRows(parsed);
    if (!rows.length) throw new Error("模型返回的字幕翻译为空");
    const byIndex = new Map(rows.map((r) => [r.index, r.text]));
    for (const item of batch) translated[item.index] = { ...item.segment, translatedText: byIndex.get(item.index)?.trim() || item.segment.text };
  }
  return { segments: translated, targetLanguage };
}

function readRowArray(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (!isRecord(v)) return [];
  for (const k of ARRAY_KEYS) if (Array.isArray(v[k])) return v[k] as unknown[];
  for (const k of ["result", "data", "output"]) { const r = readRowArray(v[k]); if (r.length) return r; }
  return [];
}

function readTranslationRows(value: unknown): Array<{ index: number; text: string }> {
  const arr = readRowArray(value);
  if (arr.length) {
    return arr.map((row) => {
      if (!isRecord(row)) return undefined;
      const rawIdx = row.index ?? row.id ?? row.lineIndex ?? row.line_index ?? row.line;
      const index = typeof rawIdx === "number" ? rawIdx : Number(rawIdx);
      const text = TEXT_KEYS.map((k) => row[k]).find((x): x is string => typeof x === "string" && Boolean(x.trim()))?.trim() ?? "";
      return Number.isInteger(index) && text ? { index, text } : undefined;
    }).filter((r): r is { index: number; text: string } => r !== undefined);
  }
  if (!isRecord(value)) return [];
  const map = MAP_KEYS.map((k) => value[k]).find((c): c is Record<string, unknown> => isRecord(c));
  if (!map) return [];
  return Object.entries(map).map(([k, v]) => {
    const index = Number(k), text = typeof v === "string" ? v.trim() : "";
    return Number.isInteger(index) && text ? { index, text } : undefined;
  }).filter((r): r is { index: number; text: string } => r !== undefined);
}
