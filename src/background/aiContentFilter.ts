import {
  applyAiBlockDecision,
  dedupeContentBlocks,
  formatBlockPreviewForAi,
  stripImageAnchors,
  type AiBlockDecision
} from "../shared/contentBlocks";
import { DEEPSEEK_WEB_PROVIDER_ID } from "../shared/deepseekWeb";
import { readArray, readRecord } from "../shared/jsonRead";
import type {
  ProviderConfig,
  ProviderId,
  SourceContentBlock,
  SourceExtractionStage,
  SourceImageCandidate,
  SourcePayload
} from "../shared/types";
import { fetchAndPrepareImages } from "./imageFetch";
import { parseModelJson } from "./modelJson";
import type { CompletionImageInput, CompletionProvider, CompletionThinking } from "./summarizer";

export interface RefineSourceResult {
  source: SourcePayload;
  changed: boolean;
}

const MIN_BLOCKS_FOR_AI_FILTER = 4;

const AI_REFINE_SYSTEM_PROMPT = [
  "你是网页正文整理助手。任务：根据给定的分块预览和附带图片，判断哪些区块应保留、哪些是重复内容或杂乱无效信息，并提取图片中与主题相关的文字内容。",
  "必须严格只输出一个 JSON 对象，不要输出 Markdown 说明或其他文字。",
  "JSON 结构：",
  '{"keepBlockIds":["B1","B2"],"dropNoiseIds":["B3"],"dropDuplicateIds":["B4"],"imageTexts":[{"id":"img-1","useful":true,"text":"图片中的关键文字、代码、报错或表格内容"}]}',
  "判断规则：",
  "1. 宁可保留正文也不要误删：主体论述、技术步骤、代码、数据表格、有信息量的论坛回复与补充段落必须放入 keepBlockIds。",
  "2. 仅把导航栏、推荐阅读、广告赞助、登录提示、无信息量的灌水复读回复、页脚版权声明放入 dropNoiseIds。",
  "3. 若后置楼层/补充块重复了前面已完整出现的观点或引用原文，放入 dropDuplicateIds。",
  "4. 若附带图片包含文字、代码、终端报错、配置截图或聊天记录，请准确转写文字放入 imageTexts（保留原有代码与数字，不要编造）；若图片仅为纯装饰、表情或无文字插图，标记 useful: false 且 text 为空字符串。",
  "5. 不要改写区块原文，只需返回区块编号。"
].join("\n");

const toPlain = (md: string): string =>
  stripImageAnchors(md)
    .replace(/```[^\n]*\n([\s\S]*?)\n```/gu, "$1")
    .replace(/^(?:#{1,6}\s+|\s*[-*]\s+|\s*\d+[.)]\s+|>\s?)/gmu, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, "$1")
    .replace(/[*_`]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

function buildRefineUserPrompt(
  source: SourcePayload,
  blocks: SourceContentBlock[],
  images: CompletionImageInput[],
  imageCandidates: SourceImageCandidate[],
  providerId: ProviderId
): string {
  const candidateMap = new Map(imageCandidates.map((c) => [c.id, c]));
  const lines = [
    `页面标题：${source.title}`,
    `页面地址：${source.url}`,
    "",
    `以下是网页提取出的 ${blocks.length} 个候选内容块预览（请对每个块做出保留或剔除判断）：`,
    ...blocks.map((b) => formatBlockPreviewForAi(b))
  ];
  if (images.length > 0) {
    lines.push(
      "",
      providerId === DEEPSEEK_WEB_PROVIDER_ID
        ? `已随本消息上传 ${images.length} 张正文图片附件（按顺序对应下列编号），请结合附件解析结果提取其中有价值的文字并填入 imageTexts：`
        : `已附带 ${images.length} 张正文图片（按顺序对应下列编号），请识别其中有价值的文字并填入 imageTexts：`
    );
    images.forEach((img, idx) => {
      const meta = candidateMap.get(img.id);
      const hint = [
        meta?.blockId ? `位于 ${meta.blockId}` : "",
        meta?.alt ? `说明：${meta.alt}` : ""
      ].filter(Boolean).join("，");
      lines.push(`- ${img.id}（第 ${idx + 1} 张，文件名 ${img.fileName}${hint ? `，${hint}` : ""}）`);
    });
  }
  return lines.join("\n");
}

function parseAiDecision(raw: string): AiBlockDecision | undefined {
  try {
    const parsed = readRecord(
      parseModelJson(raw, {
        errorPrefix: "区块整理结果无法解析",
        prefer: (v) => Boolean(readRecord(v) && (Array.isArray(readRecord(v)?.keepBlockIds) || Array.isArray(readRecord(v)?.imageTexts)))
      })
    );
    if (!parsed) return undefined;
    const readIds = (v: unknown): string[] =>
      readArray(v).filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((s) => s.trim());
    const imageTexts = readArray(parsed.imageTexts)
      .map(readRecord)
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r.id === "string"))
      .map((r) => ({
        id: String(r.id).trim(),
        text: typeof r.text === "string" ? r.text : "",
        ...(typeof r.useful === "boolean" ? { useful: r.useful } : {})
      }));
    return {
      keepBlockIds: readIds(parsed.keepBlockIds),
      dropNoiseIds: readIds(parsed.dropNoiseIds),
      dropDuplicateIds: readIds(parsed.dropDuplicateIds),
      imageTexts
    };
  } catch (error) {
    console.warn("[YouMind] ai-extract: failed to parse Block-ID JSON", error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

function appendStages(source: SourcePayload, extraStages: SourceExtractionStage[]): SourcePayload {
  if (!extraStages.length) return source;
  const existing = source.extractionDiagnostics?.stages ?? [];
  const withoutTrailing = existing.filter((s) => s.id !== "truncation");
  const truncation = existing.find((s) => s.id === "truncation");
  return {
    ...source,
    extractionDiagnostics: {
      ...(source.extractionDiagnostics ?? { stages: [] }),
      stages: [...withoutTrailing, ...extraStages, ...(truncation ? [truncation] : [])]
    }
  };
}

/**
 * Scheme 1 (C1): Block-ID AI deduplication & noise filtering combined with content-image OCR
 * (DeepSeek Web native file OCR via `ref_file_ids` + custom multimodal providers).
 * Always fails open: any network/model/parse failure falls back cleanly without blocking summary generation.
 */
export async function refineSourceWithAi(
  providerId: ProviderId,
  provider: CompletionProvider,
  config: ProviderConfig,
  source: SourcePayload,
  options: {
    supportsThinkingToggle?: boolean;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<RefineSourceResult> {
  if (source.sourceKind !== "page-readable" && source.sourceKind !== "fallback") {
    return { source, changed: false };
  }

  const rawBlocks = source.contentBlocks ?? [];
  const rawImages = source.images ?? [];
  if (rawBlocks.length === 0 && rawImages.length === 0) {
    return { source, changed: false };
  }

  // Ensure at least one synthetic block exists if images exist without pre-built blocks.
  const effectiveBlocks: SourceContentBlock[] = rawBlocks.length > 0
    ? rawBlocks
    : [{ id: "B1", kind: "section", text: source.sourceMarkdown ?? source.text, charCount: source.text.length }];

  const startedAt = Date.now();
  const deduped = dedupeContentBlocks(effectiveBlocks);
  const blocks = deduped.blocks;
  const hasSupplements = blocks.some((b) => b.kind === "supplement");

  // Fetch & downscale candidate content screenshots in background.
  const imageFetch = rawImages.length > 0
    ? await fetchAndPrepareImages(rawImages, options.fetchImpl)
    : { images: [], attempted: 0, failed: 0 };

  const shouldCallAi =
    imageFetch.images.length > 0 ||
    hasSupplements ||
    blocks.length >= MIN_BLOCKS_FOR_AI_FILTER ||
    Boolean(source.extractionDiagnostics?.lowConfidence);

  const stages: SourceExtractionStage[] = [];

  if (!shouldCallAi) {
    if (deduped.removedDuplicateIds.length > 0) {
      const rebuilt = stripImageAnchors(blocks.map((b) => b.text).join("\n\n"));
      if (rebuilt) {
        stages.push({
          id: "ai-filter",
          status: "success",
          label: "内容去重与整理",
          detail: "已合并重复段落或引用内容。",
          facts: [
            { label: "原区块数", value: String(effectiveBlocks.length) },
            { label: "保留区块", value: String(blocks.length) },
            { label: "确定性去重", value: String(deduped.removedDuplicateIds.length) }
          ]
        });
        const next = appendStages({
          ...source,
          text: rebuilt,
          sourceMarkdown: rebuilt,
          sourceText: toPlain(rebuilt)
        }, stages);
        return { source: next, changed: true };
      }
    }
    if (imageFetch.attempted > 0 && imageFetch.images.length === 0) {
      stages.push({
        id: "image-ocr",
        status: "warning",
        label: "图片文字识别",
        detail: "未能读取正文图片，已按页面文字继续生成。",
        facts: [
          { label: "候选图片", value: String(imageFetch.attempted) },
          { label: "读取失败", value: String(imageFetch.failed) }
        ]
      });
      return { source: appendStages(source, stages), changed: true };
    }
    return { source, changed: false };
  }

  // Disable model thinking during fast Block-ID selection (only for thinking-capable providers).
  const disabledThinking: CompletionThinking | undefined = options.supportsThinkingToggle
    ? { thinking: { type: "disabled" } }
    : undefined;

  const needTextDecision = hasSupplements || blocks.length >= MIN_BLOCKS_FOR_AI_FILTER || Boolean(source.extractionDiagnostics?.lowConfidence);
  let rawAiOutput: string | undefined;
  let usedVision = imageFetch.images.length > 0;
  let visionDegraded = false;

  try {
    rawAiOutput = await provider.complete(config, {
      system: AI_REFINE_SYSTEM_PROMPT,
      user: buildRefineUserPrompt(source, blocks, imageFetch.images, rawImages, providerId),
      expectJson: true,
      ...(disabledThinking ? { thinking: disabledThinking } : {}),
      ...(imageFetch.images.length > 0 ? { images: imageFetch.images } : {})
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (imageFetch.images.length > 0) {
      usedVision = false;
      visionDegraded = true;
      console.warn("[YouMind] ai-extract: multimodal refine failed, degrading to text-only", { providerId, reason: msg.slice(0, 200) });
      if (needTextDecision) {
        try {
          rawAiOutput = await provider.complete(config, {
            system: AI_REFINE_SYSTEM_PROMPT,
            user: buildRefineUserPrompt(source, blocks, [], [], providerId),
            expectJson: true,
            ...(disabledThinking ? { thinking: disabledThinking } : {})
          });
        } catch (retryErr) {
          console.warn("[YouMind] ai-extract: text-only refine failed", retryErr instanceof Error ? retryErr.message : String(retryErr));
        }
      }
    } else {
      console.warn("[YouMind] ai-extract: Block-ID refine failed, keeping extracted blocks", { providerId, reason: msg.slice(0, 200) });
    }
  }

  const decision = rawAiOutput ? parseAiDecision(rawAiOutput) : undefined;
  const elapsedMs = Math.max(0, Date.now() - startedAt);

  if (!decision) {
    if (imageFetch.attempted > 0) {
      stages.push({
        id: "image-ocr",
        status: "warning",
        label: "图片文字识别",
        detail: visionDegraded ? "当前模型不支持图片输入或识图失败，已按纯文字继续。" : "图片文字识别未返回可用结果，已跳过。",
        facts: [
          { label: "候选图片", value: String(imageFetch.attempted) },
          { label: "已读取", value: String(imageFetch.images.length) }
        ]
      });
    }
    stages.push({
      id: "ai-filter",
      status: "warning",
      label: "内容去重与整理",
      detail: "未能完成区块筛选，已保留原抽取正文。",
      facts: [
        { label: "原区块数", value: String(effectiveBlocks.length) },
        { label: "耗时", value: `${elapsedMs} ms` }
      ]
    });
    return { source: appendStages(source, stages), changed: stages.length > 0 };
  }

  const applied = applyAiBlockDecision(blocks, rawImages, decision);
  if (applied.fallbackReason) {
    console.warn("[YouMind] ai-extract: retention guard triggered", { reason: applied.fallbackReason });
  }

  if (imageFetch.attempted > 0) {
    const channel = providerId === DEEPSEEK_WEB_PROVIDER_ID ? "DeepSeek 网页端" : "多模态接口";
    stages.push({
      id: "image-ocr",
      status: visionDegraded ? "warning" : applied.insertedImageIds.length > 0 ? "success" : "skipped",
      label: "图片文字识别",
      detail: visionDegraded
        ? "当前模型不支持图片输入，已改用纯文字整理。"
        : applied.insertedImageIds.length > 0
          ? `已提取 ${applied.insertedImageIds.length} 张图片中的文字并并入正文。`
          : "图片中未检测到需要并入正文的文字内容。",
      facts: [
        { label: "识别通道", value: usedVision ? channel : "已降级跳过" },
        { label: "候选图片", value: String(imageFetch.attempted) },
        { label: "已并入正文", value: String(applied.insertedImageIds.length) }
      ]
    });
  }

  const totalDupDropped = deduped.removedDuplicateIds.length + applied.droppedDuplicateIds.length;
  stages.push({
    id: "ai-filter",
    status: applied.fallbackReason ? "warning" : "success",
    label: "内容去重与整理",
    detail: applied.fallbackReason
      ? "筛选结果偏少，已触发保底策略保留主干正文。"
      : "已完成重复与无关区块清理。",
    facts: [
      { label: "原区块数", value: String(effectiveBlocks.length) },
      { label: "保留区块", value: String(applied.keptBlockIds.length) },
      { label: "清理杂乱块", value: String(applied.droppedNoiseIds.length) },
      { label: "清理重复块", value: String(totalDupDropped) },
      { label: "耗时", value: `${elapsedMs} ms` }
    ]
  });

  const finalText = applied.text || stripImageAnchors(source.sourceMarkdown ?? source.text);
  const refinedSource: SourcePayload = appendStages({
    ...source,
    text: finalText,
    sourceMarkdown: finalText,
    sourceText: toPlain(finalText)
  }, stages);
  return { source: refinedSource, changed: true };
}
