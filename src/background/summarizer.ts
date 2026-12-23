import type { OutputCompressionMode, ProviderConfig, ProviderId, SourcePayload, SummaryMeta, SummaryResult, SummaryTimingMeta } from "../shared/types";
import { parseSummaryOutput, parseSummaryOutputWithMeta, recoverLenientStreamSummary, type ParsedSummaryOutput } from "./modelSummary";
import { buildSummaryRequestPlan } from "./summaryRequestPlanner";
import { hasSummaryTree, isMeaningfulSummaryText } from "../shared/summaryQuality";
import { resolveProviderTraits } from "./providerCapabilities";

export { parseSummaryJson, parseSummaryOutput } from "./modelSummary";

export interface CompletionThinking { thinking?: { type: "enabled" | "disabled" }; reasoningEffort?: "high" | "max"; }
export interface CompletionImageInput { id: string; mimeType: string; base64: string; bytes: Uint8Array; fileName: string; }
export interface CompletionRequest { system: string; user: string; expectJson: boolean; thinking?: CompletionThinking; webSearch?: boolean; images?: CompletionImageInput[]; }
export interface CompletionProvider { complete(config: ProviderConfig, request: CompletionRequest, onChunk?: (chunk: string) => void): Promise<string>; }

type SummaryMode = "direct" | "chunk";
interface SummaryExecutionTiming { mode: SummaryMode; chunkCount?: number; chunkConcurrency?: number; chunkDurationMs?: number; synthesisDurationMs?: number; }
interface SummaryDiagnosticStage { ok: boolean; durationMs?: number; firstChunkMs?: number; count?: number; concurrency?: number; }

const DIRECT_SUMMARY_MAX_CHARS = 40000;
const CHUNK_TARGET_CHARS = 26000;
const CONTEXT_FALLBACK_CHUNK_TARGET_CHARS = 12000;
const WEB_PROVIDER_DIRECT_MAX_CHARS = 70000;
const SUMMARY_CHUNK_CONCURRENCY = 3;
const DIRECT_SUMMARY_ATTEMPTS = 2;
const CONTEXT_LENGTH_ERROR_RE = /context[_ ]?length|maximum context|context window|too many tokens|token limit|prompt is too long|input is too long|max[_ ]?tokens.*exceed|exceeds?.*(?:context|token|length)/iu;
const RETRYABLE_MARKERS = [
  "模型返回内容为空", "没有找到 JSON 对象", "模型返回的摘要 JSON 无法解析", "模型返回的摘要不是对象",
  "模型仅返回占位摘要", "缺少 final.summary", "只返回了思考内容", "没有返回任何内容", "没有返回正文"
];
const NON_RETRYABLE_MARKERS = ["补全请求仍缺少有效 sections/points"];
const FILLER_WORD_RULE = "删除填充词：其实、实际上、基本上、需要注意的是、值得注意的是、可以说、总的来说、简单来说。";
const PRUNING_GUARDRAIL = "摘要取舍护栏：压表达，不歪曲关键事实。\n观点、步骤、方案与证据按理解价值和篇幅目标排序，不因内容类别自动豁免；预算紧张时先压缩表达与次要细节。";
const NEVER_CUT_RULE = "永不砍清单（与取舍力度无关，任何档位都必须遵守）：\n保留数字与单位；保留否定与限定条件（「仅限」「不支持」「除…以外」），不得改写成肯定；\n保留因果链的因，不只留结果；保留原文出处与链接；保留错误原文与技术标识符。";

const elapsedMs = (startedAt: number): number => Math.max(0, Date.now() - startedAt);
const withThinking = (req: CompletionRequest, thinking?: CompletionThinking): CompletionRequest => (thinking ? { ...req, thinking } : req);
const previewError = (error: unknown, raw: string): Error =>
  new Error(`${String(error)}. Model response preview: ${raw.slice(0, 500)}${raw.length > 500 ? "..." : ""}`);

const stage = (ok: boolean, durationMs?: number, firstChunkMs?: number, count?: number, concurrency?: number): SummaryDiagnosticStage => ({
  ok,
  ...(durationMs !== undefined ? { durationMs } : {}),
  ...(firstChunkMs !== undefined ? { firstChunkMs } : {}),
  ...(count !== undefined ? { count } : {}),
  ...(concurrency !== undefined ? { concurrency } : {})
});

export async function summarizeSource(
  providerId: ProviderId,
  provider: CompletionProvider,
  config: ProviderConfig,
  source: SourcePayload,
  limits: { thinking?: CompletionThinking; outputCompressionMode?: OutputCompressionMode; traceId?: string },
  onChunk?: (chunk: string) => void
): Promise<{ summary: SummaryResult; meta: SummaryMeta }> {
  const startedAt = Date.now();
  let providerDurationMs: number | undefined;
  let firstChunkMs: number | undefined;
  const diagBase = { ...(limits.traceId ? { traceId: limits.traceId } : {}), sourceKind: source.sourceKind, providerId, model: config.selectedModel, textLength: source.text.length };
  const wrappedOnChunk = onChunk ? (c: string) => { firstChunkMs ??= elapsedMs(startedAt); onChunk(c); } : undefined;
  let mode: SummaryMode = resolveProviderTraits(providerId).skipsChunking
    ? chooseSummarizationMode(source.text, WEB_PROVIDER_DIRECT_MAX_CHARS)
    : chooseSummarizationMode(source.text);

  try {
    let result: { summary: SummaryResult; parseDurationMs: number; timing: SummaryExecutionTiming };
    if (mode === "direct") {
      try {
        result = await summarizeDirectSource(provider, config, source, limits, wrappedOnChunk);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (firstChunkMs !== undefined || !CONTEXT_LENGTH_ERROR_RE.test(msg) || normalizeSummarySourceText(source.text).length <= CONTEXT_FALLBACK_CHUNK_TARGET_CHARS) throw error;
        console.warn("[YouMind] summary: direct request exceeded context length; falling back to chunked summarization", { providerId, model: config.selectedModel, textLength: source.text.length });
        mode = "chunk";
        result = await summarizeChunkedSource(provider, config, source, limits, wrappedOnChunk, CONTEXT_FALLBACK_CHUNK_TARGET_CHARS);
      }
    } else {
      result = await summarizeChunkedSource(provider, config, source, limits, wrappedOnChunk);
    }
    const { summary, parseDurationMs, timing: exec } = result;
    providerDurationMs = elapsedMs(startedAt);
    const totalMs = elapsedMs(startedAt);
    const timing: SummaryTimingMeta | undefined = limits.traceId ? {
      traceId: limits.traceId, mode: exec.mode, totalMs,
      ...(firstChunkMs !== undefined ? { providerFirstChunkMs: firstChunkMs } : {}),
      providerDurationMs, parseDurationMs,
      ...(exec.chunkCount !== undefined ? { chunkCount: exec.chunkCount } : {}),
      ...(exec.chunkConcurrency !== undefined ? { chunkConcurrency: exec.chunkConcurrency } : {}),
      ...(exec.chunkDurationMs !== undefined ? { chunkDurationMs: exec.chunkDurationMs } : {}),
      ...(exec.synthesisDurationMs !== undefined ? { synthesisDurationMs: exec.synthesisDurationMs } : {})
    } : undefined;
    try {
      console.info("[YouMind] summary diagnostic", {
        ...diagBase, ok: true, mode, totalMs,
        stages: {
          provider: stage(true, providerDurationMs, firstChunkMs),
          ...(exec.chunkCount !== undefined ? { chunks: stage(true, exec.chunkDurationMs, undefined, exec.chunkCount, exec.chunkConcurrency) } : {}),
          ...(exec.synthesisDurationMs !== undefined ? { synthesis: stage(true, exec.synthesisDurationMs, firstChunkMs) } : {}),
          parse: stage(true, parseDurationMs)
        }
      });
    } catch { /* ignore */ }
    return { summary, meta: { providerId, model: config.selectedModel, generatedAt: Date.now(), ...(timing ? { timing } : {}) } };
  } catch (error) {
    try {
      console.info("[YouMind] summary diagnostic", {
        ...diagBase, ok: false, mode, totalMs: elapsedMs(startedAt),
        stages: { provider: stage(providerDurationMs !== undefined, providerDurationMs, firstChunkMs) },
        error: error instanceof Error ? error.message : String(error)
      });
    } catch { /* ignore */ }
    throw error;
  }
}

async function summarizeDirectSource(
  provider: CompletionProvider,
  config: ProviderConfig,
  source: SourcePayload,
  limits: { thinking?: CompletionThinking; outputCompressionMode?: OutputCompressionMode },
  onChunk?: (chunk: string) => void
): Promise<{ summary: SummaryResult; parseDurationMs: number; timing: SummaryExecutionTiming }> {
  const request = withThinking(buildSummaryRequest(source, limits.outputCompressionMode), limits.thinking);
  const attempts = onChunk ? DIRECT_SUMMARY_ATTEMPTS : 1;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    let emitted = false;
    const track = onChunk ? (c: string) => { emitted = true; onChunk(c); } : undefined;
    try {
      return await runDirectSummaryAttempt(provider, config, request, track);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts - 1 || emitted || !isRetryableSummaryOutputFailure(error)) throw error;
      console.warn("[YouMind] summary: 首次生成未产出可解析摘要，自动重发一轮", {
        attempt: attempt + 1, reason: (error instanceof Error ? error.message : String(error)).slice(0, 200)
      });
    }
  }
  throw lastError;
}

async function runDirectSummaryAttempt(
  provider: CompletionProvider,
  config: ProviderConfig,
  request: CompletionRequest,
  onChunk?: (chunk: string) => void
): Promise<{ summary: SummaryResult; parseDurationMs: number; timing: SummaryExecutionTiming }> {
  const raw = await provider.complete(config, request, onChunk);
  let parsed: ParsedSummaryOutput & { parseDurationMs: number };
  try {
    parsed = parseTimedSummary(raw);
  } catch (error) {
    if (!onChunk) throw previewError(error, raw);
    return { ...(await parseStrictTreeRetryOrRecover(provider, config, request, raw)), timing: { mode: "direct" } };
  }
  if (!onChunk || (hasSummaryTree(parsed.summary) && isMeaningfulSummaryText(parsed.summary.overview))) {
    return { summary: parsed.summary, parseDurationMs: parsed.parseDurationMs, timing: { mode: "direct" } };
  }
  const retried = await parseStrictTreeRetryOrRecover(provider, config, request, raw, parsed.summary);
  return { summary: retried.summary, parseDurationMs: parsed.parseDurationMs + retried.parseDurationMs, timing: { mode: "direct" } };
}

function isRetryableSummaryOutputFailure(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  if (NON_RETRYABLE_MARKERS.some((m) => msg.includes(m))) return false;
  if (RETRYABLE_MARKERS.some((m) => msg.includes(m))) return true;
  return /Unexpected token|Unterminated string|Expected property name|Bad control character/u.test(msg);
}

async function parseStrictTreeRetryOrRecover(
  provider: CompletionProvider,
  config: ProviderConfig,
  request: CompletionRequest,
  raw: string,
  firstSummary?: SummaryResult
): Promise<{ summary: SummaryResult; parseDurationMs: number }> {
  try {
    const retryReq: CompletionRequest = {
      ...request,
      system: `${request.system}\n这是结构补全重试。只输出一个完整严格 JSON 对象，不要输出 JSONL、Markdown 或解释。\nsections 必须包含真实树状要点；不得把 overview 原文复制成 section 或 point。`,
      user: `${request.user}\n\n上一次响应只返回了 overview 或在 sections 处截断。请重新生成并补全为一份完整摘要。\n输出完整的 title、overview、sections；每个 section 必须包含至少一个真实 point。`,
      expectJson: true
    };
    const retried = parseTimedSummary(await provider.complete(config, retryReq));
    if (!hasSummaryTree(retried.summary)) throw new Error("模型返回的摘要 JSON 无法解析：补全请求仍缺少有效 sections/points");
    return retried;
  } catch (retryError) {
    const t0 = Date.now();
    const recovered = recoverLenientStreamSummary(raw);
    const fallback = recovered ?? (firstSummary && hasSummaryTree(firstSummary) ? firstSummary : undefined);
    if (!fallback) throw retryError;
    console.warn("[YouMind] summary: strict tree retry failed; keeping the first streamed summary", { recoveredFrom: recovered ? "event-stream-rebuild" : "first-parse" });
    return { summary: fallback, parseDurationMs: recovered ? elapsedMs(t0) : 0 };
  }
}

async function summarizeChunkedSource(
  provider: CompletionProvider,
  config: ProviderConfig,
  source: SourcePayload,
  limits: { thinking?: CompletionThinking; outputCompressionMode?: OutputCompressionMode },
  onChunk?: (chunk: string) => void,
  chunkTargetChars = CHUNK_TARGET_CHARS
): Promise<{ summary: SummaryResult; parseDurationMs: number; timing: SummaryExecutionTiming }> {
  let chunks: string[];
  try {
    chunks = splitContentIntoChunks(source.text, chunkTargetChars);
    if (!chunks.length) throw new Error("没有可总结的正文。");
  } catch (error) {
    throw chunkError("splitting", 0, 0, error);
  }

  const chunkStartedAt = Date.now();
  const concurrency = Math.min(SUMMARY_CHUNK_CONCURRENCY, chunks.length);
  const summaries: SummaryResult[] = new Array(chunks.length);
  const sharedContext = buildSummaryRequestPlan(source, "off", false, false).sourceContext;
  const chunkThinking: CompletionThinking | undefined = limits.thinking ? { thinking: { type: "disabled" } } : undefined;
  let completed = 0, nextIndex = 0;
  let firstFailure: { index: number; error: unknown } | undefined;

  const runWorker = async () => {
    while (!firstFailure) {
      const index = nextIndex++;
      if (index >= chunks.length) return;
      try {
        const chunkText = chunks[index] ?? "";
        const chunkPlan = buildSummaryRequestPlan({ ...source, text: chunkText }, "off", false, false);
        const req = withThinking({
          system: chunkSummarySystemPrompt(),
          user: [
            `请总结以下长内容的第 ${index + 1}/${chunks.length} 段。`,
            "这是内部中间提炼，不是最终展示给用户的摘要。",
            "输出紧凑 SummaryResult，但必须保留本段中的事实、数字、步骤、例子、限制、结论和可复用细节，供最终合成使用。",
            "", sharedContext, `分块：第 ${index + 1}/${chunks.length} 段`, chunkPlan.lengthGuidance, "", chunkText
          ].join("\n"),
          expectJson: true
        }, chunkThinking);
        const raw = await provider.complete(config, req);
        try {
          summaries[index] = parseSummaryOutput(raw);
          completed += 1;
          onChunk?.(`${JSON.stringify({ type: "chunk_progress", completed, total: chunks.length, stage: "chunk" })}\n`);
        } catch (parseError) { throw previewError(parseError, raw); }
      } catch (error) { firstFailure ??= { index, error }; return; }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, runWorker));
  if (firstFailure) throw chunkError("chunk summarization", firstFailure.index, chunks.length, firstFailure.error);
  const chunkDurationMs = elapsedMs(chunkStartedAt);

  try {
    onChunk?.(`${JSON.stringify({ type: "chunk_progress", completed: chunks.length, total: chunks.length, stage: "synthesis" })}\n`);
    const synthStartedAt = Date.now();
    const notes = summaries.map((s, i) => `## 第 ${i + 1}/${summaries.length} 段中间摘要\n${JSON.stringify(s)}`).join("\n\n");
    const plan = buildSummaryRequestPlan(source, limits.outputCompressionMode);
    const req = withThinking({
      system: summarySystemPrompt(limits.outputCompressionMode),
      user: [
        "请把以下分块中间摘要合成为一份最终摘要。",
        "最终结果必须是一个 canonical SummaryResult：一个 title、一段 overview、一棵 tree。",
        "不要输出分块分页，不要按 chunk 单独展示；按全篇主题、时间线或论证链重组。",
        "不要补充来源中没有的信息；不要启用联网搜索。",
        "", plan.sourceContext, `原文长度约 ${normalizeSummarySourceText(source.text).length} 字符`, `分块总数：${summaries.length}`, plan.lengthGuidance, "", notes
      ].join("\n"),
      expectJson: true
    }, limits.thinking);
    const raw = await provider.complete(config, req, onChunk);
    const synthesisDurationMs = elapsedMs(synthStartedAt);
    let parsed: ParsedSummaryOutput & { parseDurationMs: number };
    try { parsed = parseTimedSummary(raw); } catch (parseError) { throw previewError(parseError, raw); }
    return {
      summary: parsed.summary,
      parseDurationMs: parsed.parseDurationMs,
      timing: { mode: "chunk", chunkCount: chunks.length, chunkConcurrency: concurrency, chunkDurationMs, synthesisDurationMs }
    };
  } catch (error) {
    throw chunkError("synthesis", chunks.length, chunks.length, error);
  }
}

function parseTimedSummary(raw: string): ParsedSummaryOutput & { parseDurationMs: number } {
  const t0 = Date.now();
  return { ...parseSummaryOutputWithMeta(raw), parseDurationMs: elapsedMs(t0) };
}

export function chooseSummarizationMode(text: string, maxDirectChars = DIRECT_SUMMARY_MAX_CHARS): SummaryMode {
  const normalized = normalizeSummarySourceText(text);
  if (!normalized) return "direct";
  if (!Number.isFinite(maxDirectChars) || maxDirectChars <= 0) return "chunk";
  return normalized.length <= Math.floor(maxDirectChars) ? "direct" : "chunk";
}

export function splitContentIntoChunks(text: string, targetChars = CHUNK_TARGET_CHARS): string[] {
  const normalized = normalizeSummarySourceText(text);
  if (!normalized) return [];
  const target = !Number.isFinite(targetChars) || targetChars <= 0 ? Math.max(1, normalized.length) : Math.max(1, Math.floor(targetChars));
  const maxChars = Math.max(target, Math.ceil(target * 1.25));
  const chunks: string[] = [];
  let current = "";
  const append = (piece: string) => {
    if (!piece) return;
    if (!current) { current = piece; return; }
    if (current.length + 2 + piece.length <= target) { current = `${current}\n\n${piece}`; return; }
    chunks.push(current);
    current = piece;
  };
  for (const para of normalized.split(/\n{2,}/)) {
    const clean = para.trim();
    if (!clean) continue;
    (clean.length > maxChars ? splitLongParagraph(clean, target) : [clean]).forEach(append);
  }
  if (current) chunks.push(current);
  return chunks;
}

export const normalizeSummarySourceText = (text: string): string =>
  text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).join("\n\n");

function splitLongParagraph(paragraph: string, target: number): string[] {
  const units = paragraph.match(/[^。！？!?；;.]+[。！？!?；;.]*\s*|[。！？!?；;.]+\s*/g) ?? [paragraph];
  const pieces: string[] = [];
  let current = "";
  const flush = () => { if (current) { pieces.push(current.trim()); current = ""; } };
  for (const unit of units) {
    if (unit.length > target) {
      flush();
      for (let off = 0; off < unit.length; off += target) {
        const s = unit.slice(off, off + target).trim();
        if (s) pieces.push(s);
      }
      continue;
    }
    if (!current || current.length + unit.length <= target) current += unit;
    else { flush(); current = unit; }
  }
  flush();
  return pieces;
}

const chunkError = (stageName: "splitting" | "chunk summarization" | "synthesis", pos: number, total: number, err: unknown): Error => {
  const msg = err instanceof Error ? err.message : String(err);
  return new Error(stageName === "chunk summarization"
    ? `分块失败：${stageName}，第 ${pos + 1}/${total} 段。${msg}`
    : `分块失败：${stageName}，已处理 ${pos}/${total} 段。${msg}`);
};

export function buildSummaryRequest(source: SourcePayload, outputCompressionMode: OutputCompressionMode = "off"): CompletionRequest {
  const normalizedText = normalizeSummarySourceText(source.text);
  const plan = buildSummaryRequestPlan({ ...source, text: normalizedText }, outputCompressionMode);
  return {
    system: summarySystemPrompt(outputCompressionMode),
    user: ["请总结以下内容。", "", plan.sourceContext, plan.lengthGuidance, ...(plan.extractionStatus ? ["", plan.extractionStatus] : []), "", normalizedText].join("\n"),
    expectJson: true
  };
}

const COMPRESSION_GUIDANCE: Record<Exclude<OutputCompressionMode, "off">, string> = {
  lite: [
    "摘要取舍档位：标准。尽量保留作者论证骨架与主要独立观点；只删重复解释、空泛评价、过渡句。",
    FILLER_WORD_RULE,
    "预算紧张时先缩短表达、合并重复内容，再删次要例子和旁支；保留每个主要观点的独有结论与必要论据。",
    "反例：把观点压成无法区分的空泛标签。正例：合并重复表达，同时保留各主要观点的结论与关键证据。"
  ].join("\n"),
  full: [
    "摘要取舍档位：精简。只保留读懂这篇必需的内容；同义观点合并，弱例子、作者个人铺垫、与主旨无关的旁支可删。",
    FILLER_WORD_RULE,
    "预算紧张时优先保留结论、支撑结论的必要证据与核心因果链；删去不影响理解的内容。",
    "反例：保留「项目背景」整节介绍作者动机。正例：整节删除，动机已由结论隐含。"
  ].join("\n"),
  ultra: [
    "摘要取舍档位：极简。先对每个 section / point 问「它在不在都不影响理解？」——在就删。",
    FILLER_WORD_RULE,
    "只留结论、最关键证据、必要动作与关键数字；允许整节删除。",
    "反例：保留「作者写作动机」与「文章发表背景」两个 section。正例：两节都删，只留核心结论与关键数字。"
  ].join("\n")
};

export const outputCompressionSystemGuidance = (mode: OutputCompressionMode | undefined): string =>
  mode && mode !== "off" ? COMPRESSION_GUIDANCE[mode] : "";

const CHUNK_SYSTEM_PROMPT = [
  "你是网页和视频字幕总结助手。当前任务是分段中间提炼，不是最终摘要。",
  "只输出一个严格 JSON 对象，不要输出 JSONL 事件流，不要输出 overview_delta/section/point/child 事件，不要输出 Markdown。",
  "JSON 格式：{\"title\":\"本段主题\",\"overview\":\"一句话概括本段核心\",\"sections\":[{\"title\":\"一级主题\",\"points\":[{\"text\":\"二级主题\",\"children\":[{\"text\":\"具体事实\"}]}]}]}",
  "overview 只写一句话，概括本段核心；不要写多段概览。",
  "保留本段中的事实、数字、步骤、例子、限制、结论和可复用细节，供最终合成使用。",
  "不要输出分块编号或分页标记。",
  "不输出 emoji、免责声明、推测性表述或空泛评价。",
  "只基于给定内容，不要编造、不要补全源中不存在的信息。",
  "保留关键术语、API 名、参数名、命令、路径、版本号、错误原文和 URL，不要意译。",
  "省略广告、赞助内容、产品推销、CTA。",
  NEVER_CUT_RULE
].join("\n");
const chunkSummarySystemPrompt = () => CHUNK_SYSTEM_PROMPT;

const SUMMARY_SYSTEM_BASE = [
  "你是网页和视频字幕总结助手。",
  "只输出最终摘要；不要输出规划、推理步骤、'最终答案'等前缀或元说明。",
  "输出风格参考 YouMind：先给一段信息密度高的中文概览，再给树状层级要点。",
  "优先输出 JSONL 事件流，每行一个 JSON 对象，不要使用 Markdown，不要输出事件之外的解释。",
  "JSONL 事件格式：{\"type\":\"overview_delta\",\"text\":\"中文概览增量\"}、{\"type\":\"section\",\"index\":0,\"title\":\"一级主题\"}、{\"type\":\"point\",\"section\":0,\"index\":0,\"text\":\"二级主题\"}、{\"type\":\"child\",\"section\":0,\"point\":0,\"index\":0,\"text\":\"具体事实或结论\"}。",
  "全部事件输出完毕后，最后输出一行轻量结束事件 {\"type\":\"done\",\"title\":\"页面标题\"}；不要在末尾重复输出整份摘要 JSON。",
  "所有 JSONL 事件直接组成最终摘要，请从第一行就按当前取舍档位选定内容，不要遗漏已选中的概览或三级细节。",
  "如果无法按 JSONL 输出，则输出一个完整严格 JSON 对象 {\"title\":\"...\",\"overview\":\"中文概览段落\",\"sections\":[{\"title\":\"一级主题\",\"points\":[{\"text\":\"二级主题\",\"children\":[{\"text\":\"具体事实或结论\"}]}]}]} 作为 fallback，遵守同一完整性要求。",
  "overview 用一段中文概览，概括主张、因果关系、关键对象和结论；不要以“总结：”“概览：”“总览：”开头，也不要写空泛套话。适当保留 1-2 个原文短摘录（不超过 25 字），用「」括起以增强可信度。",
  "摘要长度由取舍档位与有效信息量共同决定，不与原文长度成比例：原文长不等于摘要必须长。",
  "取舍档位优先于长度信号：档位要求删掉的内容，任何长度提示都不得要求补回。",
  "输出顺序是硬约束：先输出某个 section 的 section 事件，紧接着输出该 section 的全部 point 及其 children，全部输出完才允许输出下一个 section。",
  "禁止规划式输出：不得先把后续 section 的标题列出来再回头补内容，也不得预声明尚未展开的 section。",
  "不要固定一级主题、二级主题或具体子点数量；根据取舍档位、信息密度和论证层级自适应展开。",
  "标题和 URL 只作为辅助线索；如果正文内容与标题或 URL 暗示冲突，以正文为准。",
  "页面策略只用于决定关注重点，不得强制固定标题、层级数量或输出模板。",
  "区分已确认事实、作者观点、他人观点和推测；不要把观点改写成事实。",
  "保留关键术语、API 名、参数名、命令、路径、版本号、错误原文和 URL，不要意译。",
  "省略广告、赞助内容、产品推销、折扣码、CTA（号召行动）；不要提及你跳过了什么，不要输出品牌推广语言。",
  "保留重要事实、示例、结论和建议。",
  "忽略导航栏、页脚、推荐阅读、订阅弹窗、版权声明、站点说明和与正文无关的评论区内容。",
  "如果正文明显残缺或只有导航/占位内容，说明可用内容不足，不要根据标题或常识补全。",
  "每个 section 聚焦一个一级主题，标题要具体；point.text 优先写二级主题或判断，不要只写一个模糊名词。",
  "children 是三级细节层，必须写具体：事实、理由、限制、数字、例子、步骤、结论、对比、条件。不要只写标签性短语（如\"使用简单\"），要用最短准确表述保留理解所需的关键链条；次要细节按篇幅目标取舍。",
  "不要删关键事实，也不要用固定模板凑数；摘要层级应服务于内容本身。取舍只压表达，不压事实。",
  "不输出 emoji、免责声明、推测性表述或空泛评价。",
  "只基于给定内容，严格对照原文；不要编造、不要补全残缺内容、不要添加源中不存在的信息。"
].join("\n");

const summarySystemPrompt = (mode: OutputCompressionMode = "off"): string =>
  (mode === "off" ? [SUMMARY_SYSTEM_BASE, NEVER_CUT_RULE] : [SUMMARY_SYSTEM_BASE, COMPRESSION_GUIDANCE[mode], PRUNING_GUARDRAIL, NEVER_CUT_RULE]).join("\n");
