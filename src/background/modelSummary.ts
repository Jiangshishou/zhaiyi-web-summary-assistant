import { parseModelJson } from "./modelJson";
import { isRecord } from "../shared/jsonRead";
import { extractPartialJsonStringValue } from "../shared/partialJson";
import type { SummaryPoint, SummaryResult, SummarySection } from "../shared/types";
import { buildSummaryDraftFromEvents, parseSummaryStreamEventLine, parseSummaryStreamEvents } from "../shared/summaryStreamEvents";
import { finalizeSummary, firstMeaningfulSummaryPointText, hasAnySummaryText, hasMeaningfulSummary, hasMeaningfulSummaryPoint, hasSummaryTree, isMeaningfulSummaryText, removeOverviewDuplicatePoints } from "../shared/summaryQuality";

const OVERVIEW_KEYS = ["overview", "summary", "abstract", "description", "intro", "introduction", "总览", "摘要"];
const SECTION_KEYS = ["sections", "keyPoints", "key_points", "outline", "topics", "chapters", "items"];
const SECTION_TITLE_KEYS = ["title", "heading", "name", "topic", "section"];
const SECTION_POINT_KEYS = ["points", "items", "bullets", "keyPoints", "key_points", "children", "details", "subpoints", "subPoints"];
const SECTION_FALLBACK_TEXT_KEYS = ["text", "point", "content", "summary", "value"];
const POINT_TEXT_KEYS = ["text", "point", "content", "summary", "title", "heading", "name", "value"];
const POINT_CHILD_KEYS = ["children", "details", "items", "subpoints", "subPoints", "bullets", "points"];
const DEFAULT_TITLE = "当前页面";
const ERR_PREFIX = "模型返回的摘要 JSON 无法解析";

export interface ParsedSummaryOutput {
  summary: SummaryResult;
  hasStreamEvents: boolean;
  hasFinalOrDoneEvent: boolean;
}

export function parseSummaryJson(raw: string): SummaryResult {
  const value = parseModelJson(raw, { prefer: isSummaryLikeObject, errorPrefix: ERR_PREFIX });
  if (!isSummaryLikeObject(value)) {
    throw new Error(`${ERR_PREFIX}：${hasAnySummaryLikeText(value) ? "模型仅返回占位摘要" : "缺少有效 overview 或 sections"}`);
  }
  const summary = normalizeSummary(value);
  if (!hasMeaningfulSummary(summary)) throw new Error(`${ERR_PREFIX}：模型仅返回占位摘要`);
  return summary;
}

export const parseSummaryOutput = (raw: string): SummaryResult => parseSummaryOutputWithMeta(raw).summary;

const stripEventLines = (raw: string): string =>
  raw.split(/\r?\n/u).filter((line) => !parseSummaryStreamEventLine(line)).join("\n").trim();

export function parseSummaryOutputWithMeta(raw: string): ParsedSummaryOutput {
  let events: ReturnType<typeof parseSummaryStreamEvents>;
  try {
    events = parseSummaryStreamEvents(raw, { strict: true });
  } catch (error) {
    const recovered = recoverTruncatedStrictJsonSummary(raw);
    if (recovered) return { summary: recovered, hasStreamEvents: true, hasFinalOrDoneEvent: false };
    throw error;
  }

  const contentEvents = events.filter((e) => e.type !== "chunk_progress");
  const streamDraft = buildSummaryDraftFromEvents(contentEvents);
  if (streamDraft?.finalSummary) {
    const fs = streamDraft.finalSummary;
    const normalized = normalizeSummary(finalizeSummary(fs, { title: fs.title, overview: streamDraft.overview, sections: streamDraft.sections }));
    if (!hasMeaningfulSummary(normalized)) {
      throw new Error(`${ERR_PREFIX}：${hasAnySummaryText(fs) ? "模型仅返回占位摘要" : "缺少有效 overview 或 sections"}`);
    }
    return { summary: normalized, hasStreamEvents: true, hasFinalOrDoneEvent: true };
  }

  if (contentEvents.length === 0) {
    const strictInput = events.length === 0 ? raw : stripEventLines(raw);
    try {
      return { summary: parseSummaryJson(strictInput), hasStreamEvents: false, hasFinalOrDoneEvent: false };
    } catch (error) {
      const recovered = recoverTruncatedStrictJsonSummary(strictInput);
      if (recovered) return { summary: recovered, hasStreamEvents: false, hasFinalOrDoneEvent: false };
      throw error;
    }
  }

  if (streamDraft && hasAnySummaryText({ title: "", overview: streamDraft.overview, sections: streamDraft.sections })) {
    const title = streamDraft.title?.trim() || extractPartialJsonStringValue(raw, "title")?.trim() || DEFAULT_TITLE;
    const normalized = normalizeSummary({ title, overview: streamDraft.overview, sections: streamDraft.sections });
    if (!hasMeaningfulSummary(normalized)) throw new Error(`${ERR_PREFIX}：模型仅返回占位摘要`);
    return { summary: normalized, hasStreamEvents: true, hasFinalOrDoneEvent: Boolean(streamDraft.done) };
  }

  const fallbackText = stripEventLines(raw);
  if (!fallbackText) throw new Error(`${ERR_PREFIX}：${streamDraft?.done ? "缺少有效 overview 或 sections" : "缺少 final.summary"}`);
  try {
    return { summary: parseSummaryJson(fallbackText), hasStreamEvents: false, hasFinalOrDoneEvent: false };
  } catch (error) {
    const recovered = recoverTruncatedStrictJsonSummary(raw);
    if (recovered) return { summary: recovered, hasStreamEvents: true, hasFinalOrDoneEvent: false };
    throw error;
  }
}

function recoverTruncatedStrictJsonSummary(raw: string): SummaryResult | undefined {
  const overview = normalizeOverviewText(extractPartialJsonStringValue(raw, "text") ?? "")
    || normalizeOverviewText(extractPartialJsonStringValue(raw, "overview") ?? "");
  if (!isMeaningfulSummaryText(overview) || overview.length < 8) return undefined;
  return { title: extractPartialJsonStringValue(raw, "title")?.trim() || DEFAULT_TITLE, overview, sections: [] };
}

export function recoverLenientStreamSummary(raw: string): SummaryResult | undefined {
  const draft = buildSummaryDraftFromEvents(parseSummaryStreamEvents(raw).filter((e) => e.type !== "chunk_progress"));
  if (!draft) return undefined;
  const title = draft.title?.trim() || extractPartialJsonStringValue(raw, "title")?.trim() || DEFAULT_TITLE;
  const fs = draft.finalSummary;
  const merged = fs ? finalizeSummary(fs, { title: fs.title, overview: draft.overview, sections: draft.sections }) : { title, overview: draft.overview, sections: draft.sections };
  const summary = normalizeSummary(merged);
  return hasSummaryTree(summary) ? summary : undefined;
}

const readFirstString = (r: Record<string, unknown>, keys: string[], fallback = ""): string => {
  for (const k of keys) if (typeof r[k] === "string" && (r[k] as string).trim()) return (r[k] as string).trim();
  return fallback;
};
const readFirstArray = (r: Record<string, unknown>, keys: string[]): unknown[] => {
  for (const k of keys) if (Array.isArray(r[k])) return r[k] as unknown[];
  return [];
};
const normalizeOverviewText = (v: string): string => v.replace(/^(?:总结|概览|总览)\s*[:：]\s*/u, "").trim();

const hasAnyPoint = (v: unknown): boolean =>
  typeof v === "string" ? Boolean(v.trim()) : isRecord(v) && (Boolean(readFirstString(v, POINT_TEXT_KEYS)) || readFirstArray(v, POINT_CHILD_KEYS).some(hasAnyPoint));

const isSummaryLikeObject = (v: unknown): boolean =>
  isRecord(v) && (
    isMeaningfulSummaryText(normalizeOverviewText(readFirstString(v, OVERVIEW_KEYS))) ||
    readFirstArray(v, SECTION_KEYS).some((row) =>
      typeof row === "string" ? Boolean(row.trim())
        : isRecord(row) && (readFirstArray(row, SECTION_POINT_KEYS).map(normalizePoint).some(hasMeaningfulSummaryPoint) || Boolean(readFirstString(row, SECTION_FALLBACK_TEXT_KEYS)))
    )
  );

const hasAnySummaryLikeText = (v: unknown): boolean =>
  isRecord(v) && (
    Boolean(normalizeOverviewText(readFirstString(v, OVERVIEW_KEYS))) ||
    readFirstArray(v, SECTION_KEYS).some((row) =>
      typeof row === "string" ? Boolean(row.trim())
        : isRecord(row) && (Boolean(readFirstString(row, SECTION_FALLBACK_TEXT_KEYS)) || readFirstArray(row, SECTION_POINT_KEYS).some(hasAnyPoint))
    )
  );

function normalizeSummary(value: unknown): SummaryResult {
  if (!isRecord(value)) throw new Error("模型返回的摘要不是对象");
  const title = readFirstString(value, ["title", "heading", "name"], DEFAULT_TITLE);
  const rawOverview = normalizeOverviewText(readFirstString(value, OVERVIEW_KEYS));
  const parsedSections = readFirstArray(value, SECTION_KEYS).map(normalizeSection).filter((s) => s.points.length > 0);
  const meaningful = isMeaningfulSummaryText(rawOverview);
  const sections = meaningful ? removeOverviewDuplicatePoints(parsedSections, rawOverview) : parsedSections;
  return { title, overview: meaningful ? rawOverview : firstMeaningfulSummaryPointText(sections), sections };
}

function normalizeSection(value: unknown): SummarySection {
  if (typeof value === "string") return { title: "要点", points: [{ text: value.trim() }] };
  if (!isRecord(value)) return { title: "要点", points: [] };
  const points = readFirstArray(value, SECTION_POINT_KEYS).map(normalizePoint).filter(hasMeaningfulSummaryPoint);
  const fb = readFirstString(value, SECTION_FALLBACK_TEXT_KEYS);
  return { title: readFirstString(value, SECTION_TITLE_KEYS, "要点"), points: points.length ? points : fb ? [{ text: fb }] : [] };
}

function normalizePoint(value: unknown): SummaryPoint {
  if (typeof value === "string") return { text: value.trim() };
  if (!isRecord(value)) return { text: "" };
  const children = readFirstArray(value, POINT_CHILD_KEYS).map(normalizePoint).filter(hasMeaningfulSummaryPoint);
  return { text: readFirstString(value, POINT_TEXT_KEYS), ...(children.length ? { children } : {}) };
}
