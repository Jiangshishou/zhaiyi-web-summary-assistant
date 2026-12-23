import type { SourceContentBlock, SourceImageCandidate } from "./types";

export interface ContentBlockDedupeResult {
  blocks: SourceContentBlock[];
  removedDuplicateIds: string[];
}

export interface AiBlockDecision {
  keepBlockIds: string[];
  dropNoiseIds: string[];
  dropDuplicateIds: string[];
  imageTexts: Array<{ id: string; text: string; useful?: boolean }>;
}

export interface AppliedBlockDecision {
  text: string;
  keptBlockIds: string[];
  droppedNoiseIds: string[];
  droppedDuplicateIds: string[];
  insertedImageIds: string[];
  fallbackReason?: string;
}

const MAX_BLOCKS = 36;
const TARGET_MERGE_CHARS = 750;
const MIN_STANDALONE_CHARS = 240;
const MIN_RETENTION_RATIO = 0.15;
const MIN_GUARD_TOTAL_CHARS = 300;
const IMAGE_ANCHOR_RE = /<!--ym-img:(img-\d+)-->/gu;

const normalizeKey = (text: string): string =>
  text
    .replace(IMAGE_ANCHOR_RE, " ")
    .replace(/^#{1,6}\s+(?:#\d+|回复\s*#\d+|评论\s*#\d+)[^\n]*$/gmu, " ")
    .replace(/^#{1,6}\s+/gmu, "")
    .replace(/^>\s?/gmu, "")
    .replace(/[`*_~[\]()]/gu, " ")
    .replace(/[\s\p{P}]+/gu, "")
    .toLowerCase();

const extractHeadingTitle = (text: string): string | undefined => {
  const firstLine = text.trim().split("\n")[0]?.trim() ?? "";
  const m = firstLine.match(/^#{1,6}\s+(.+)$/u);
  return m?.[1]?.trim().slice(0, 80) || undefined;
};

const classifyBlockKind = (
  text: string,
  defaultKind: SourceContentBlock["kind"] = "section"
): SourceContentBlock["kind"] => {
  const trimmed = text.trim();
  if (/^##\s+(?:#\d+|回复\s*#\d+|评论\s*#\d+|推文|正文)/u.test(trimmed)) return "post";
  if (/^```[\s\S]*```$/u.test(trimmed)) return "code";
  if (/^\|.+\|\n\|(?:\s*:?-{3,}:?\s*\|)+/mu.test(trimmed)) return "table";
  if (trimmed.split("\n").every((line) => !line.trim() || line.trim().startsWith(">"))) return "quote";
  return defaultKind;
};

const isPureHeadingLine = (text: string): boolean => {
  const lines = text.trim().split("\n").filter((l) => l.trim().length > 0);
  return lines.length === 1 && /^#{1,6}\s+\S/u.test(lines[0]);
};

const isPostBoundaryHeading = (text: string): boolean =>
  /^#{1,3}\s+(?:#\d+|回复\s*#\d+|评论\s*#\d+|推文|正文|评论)/u.test(text.trim());

/**
 * Splits structured Markdown into semantic blocks suitable for deterministic dedupe
 * and compact Block-ID AI filtering without rewriting source prose.
 */
export function buildContentBlocksFromMarkdown(
  markdown: string,
  options: {
    sourceEngine?: SourceContentBlock["sourceEngine"];
    defaultKind?: SourceContentBlock["kind"];
    supplements?: Array<{ text: string; title?: string; sourceEngine?: SourceContentBlock["sourceEngine"] }>;
  } = {}
): SourceContentBlock[] {
  const normalized = markdown.replace(/\r\n?/gu, "\n").trim();
  if (!normalized && !options.supplements?.length) return [];

  const rawUnits = splitPreservingFences(normalized);
  const grouped: Array<{ text: string; kind: SourceContentBlock["kind"]; title?: string; sourceEngine?: SourceContentBlock["sourceEngine"] }> = [];

  for (const unit of rawUnits) {
    const trimmed = unit.trim();
    if (!trimmed) continue;
    const isHeadingStart = /^#{1,3}\s+\S/u.test(trimmed);
    const isPostHeading = isPostBoundaryHeading(trimmed);
    const kind = classifyBlockKind(trimmed, options.defaultKind ?? "section");
    const prev = grouped[grouped.length - 1];
    const attachToHeading = Boolean(prev && !isHeadingStart && isPureHeadingLine(prev.text));
    const attachToSamePost = Boolean(
      prev &&
      !isHeadingStart &&
      !isPostHeading &&
      prev.kind === "post" &&
      prev.text.length + 2 + trimmed.length <= TARGET_MERGE_CHARS * 2
    );
    const canMergeProse = Boolean(
      prev &&
      !isHeadingStart &&
      kind !== "post" &&
      prev.kind !== "post" &&
      prev.text.length + 2 + trimmed.length <= TARGET_MERGE_CHARS &&
      (prev.text.length < MIN_STANDALONE_CHARS || trimmed.length < MIN_STANDALONE_CHARS)
    );
    if ((attachToHeading || attachToSamePost || canMergeProse) && prev) {
      prev.text = `${prev.text}\n\n${trimmed}`;
    } else {
      grouped.push({
        text: trimmed,
        kind: isPostHeading ? "post" : kind,
        title: extractHeadingTitle(trimmed),
        sourceEngine: options.sourceEngine
      });
    }
  }

  // Collapse tail blocks if page has more than MAX_BLOCKS sections so Block-ID prompt stays compact.
  while (grouped.length > MAX_BLOCKS - (options.supplements?.length ?? 0)) {
    let bestIdx = 0;
    let bestLen = Infinity;
    for (let i = 0; i < grouped.length - 1; i += 1) {
      if (grouped[i].kind === "post" && grouped[i + 1].kind === "post" && grouped.length <= MAX_BLOCKS) continue;
      const combined = grouped[i].text.length + grouped[i + 1].text.length;
      if (combined < bestLen) {
        bestLen = combined;
        bestIdx = i;
      }
    }
    const a = grouped[bestIdx];
    const b = grouped[bestIdx + 1];
    grouped.splice(bestIdx, 2, {
      text: `${a.text}\n\n${b.text}`,
      kind: a.kind,
      title: a.title ?? b.title,
      sourceEngine: a.sourceEngine
    });
  }

  for (const sup of options.supplements ?? []) {
    const trimmed = sup.text.trim();
    if (!trimmed) continue;
    grouped.push({
      text: trimmed,
      kind: "supplement",
      title: sup.title ?? extractHeadingTitle(trimmed),
      sourceEngine: sup.sourceEngine ?? "readability"
    });
  }

  return grouped.map((item, idx) => ({
    id: `B${idx + 1}`,
    kind: item.kind,
    ...(item.title ? { title: item.title } : {}),
    text: item.text,
    charCount: item.text.length,
    ...(item.sourceEngine ? { sourceEngine: item.sourceEngine } : {})
  }));
}

function splitPreservingFences(markdown: string): string[] {
  if (!markdown) return [];
  const lines = markdown.split("\n");
  const units: string[] = [];
  let buf: string[] = [];
  let inFence = false;

  const flush = () => {
    const joined = buf.join("\n").trim();
    if (joined) units.push(joined);
    buf = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/u.test(trimmed)) {
      inFence = !inFence;
      buf.push(line);
      continue;
    }
    if (!inFence && /^#{1,3}\s+\S/u.test(trimmed) && buf.length > 0) {
      flush();
      buf.push(line);
      continue;
    }
    if (!inFence && trimmed === "") {
      flush();
      continue;
    }
    buf.push(line);
  }
  flush();
  return units;
}

/**
 * Finds paragraphs in `secondaryMarkdown` that carry substantial content absent from `primaryMarkdown`.
 * Used to combine Defuddle + Readability without duplicating overlapping paragraphs.
 */
export function extractMissingSupplements(
  primaryMarkdown: string,
  secondaryMarkdown: string,
  minUnitChars = 80
): string[] {
  const primaryKey = normalizeKey(primaryMarkdown);
  if (!secondaryMarkdown.trim()) return [];
  const primaryChunks = splitPreservingFences(primaryMarkdown)
    .map(normalizeKey)
    .filter((k) => k.length >= 24);
  const seenSup = new Set<string>();
  const missing: string[] = [];

  for (const unit of splitPreservingFences(secondaryMarkdown)) {
    const trimmed = unit.trim();
    if (trimmed.length < minUnitChars) continue;
    const key = normalizeKey(trimmed);
    if (key.length < 35) continue;
    if (seenSup.has(key)) continue;
    if (primaryKey.includes(key)) continue;
    // Check substring overlap against individual primary chunks (handles minor heading/formatting variance).
    const probe = key.length > 90 ? key.slice(15, 75) : key;
    if (probe.length >= 30 && primaryKey.includes(probe)) continue;
    if (primaryChunks.some((chunk) => chunk.length >= 35 && key.includes(chunk) && chunk.length >= key.length * 0.7)) continue;
    seenSup.add(key);
    missing.push(trimmed);
  }
  return missing;
}

/**
 * Zero-cost deterministic deduplication: removes exact duplicate blocks and
 * redundant forum quote-only blocks whose quoted text already appeared in an earlier block.
 */
export function dedupeContentBlocks(blocks: SourceContentBlock[]): ContentBlockDedupeResult {
  const kept: SourceContentBlock[] = [];
  const seenKeys: string[] = [];
  const removedDuplicateIds: string[] = [];

  for (const block of blocks) {
    const key = normalizeKey(block.text);
    if (key.length < 24) {
      kept.push(block);
      continue;
    }
    const exactMatch = seenKeys.includes(key);
    const quoteDuplicate = block.kind === "quote" && seenKeys.some((prev) => prev.length >= key.length && prev.includes(key));
    const supplementDuplicate =
      block.kind === "supplement" &&
      seenKeys.some((prev) => prev.includes(key) || (key.length > 80 && prev.includes(key.slice(12, 72))));
    if (exactMatch || quoteDuplicate || supplementDuplicate) {
      removedDuplicateIds.push(block.id);
      continue;
    }
    // Strip duplicated leading forum quote lines (`> ...`) when quoted text already appeared earlier.
    const cleanedText = stripRepeatedForumQuotes(block.text, seenKeys);
    const cleanedBlock = cleanedText === block.text
      ? block
      : { ...block, text: cleanedText, charCount: cleanedText.length };
    const cleanedKey = normalizeKey(cleanedBlock.text);
    if (cleanedKey.length < 8 && block.text.length >= 24) {
      removedDuplicateIds.push(block.id);
      continue;
    }
    kept.push(cleanedBlock);
    if (cleanedKey.length >= 24) seenKeys.push(cleanedKey);
  }

  return { blocks: kept, removedDuplicateIds };
}

function stripRepeatedForumQuotes(text: string, seenKeys: string[]): string {
  if (!seenKeys.length || !text.includes("\n>") && !text.startsWith(">")) return text;
  const paragraphs = text.split(/\n{2,}/u);
  const out: string[] = [];
  for (const para of paragraphs) {
    const lines = para.split("\n");
    const isQuotePara = lines.every((l) => !l.trim() || l.trim().startsWith(">"));
    if (isQuotePara) {
      const qKey = normalizeKey(para);
      if (qKey.length >= 30 && seenKeys.some((prev) => prev.includes(qKey))) continue;
    }
    out.push(para);
  }
  return out.join("\n\n").trim() || text;
}

export function formatBlockPreviewForAi(block: SourceContentBlock): string {
  const clean = block.text.replace(IMAGE_ANCHOR_RE, " [含配图 $1] ").replace(/\s+/gu, " ").trim();
  const preview = clean.length <= 220 ? clean : `${clean.slice(0, 150)} … ${clean.slice(-60)}`;
  const meta = [block.kind, block.sourceEngine, `${block.charCount}字`, block.title ? `标题:${block.title}` : ""].filter(Boolean).join(" | ");
  return `[${block.id}] (${meta})\n${preview}`;
}

export function applyAiBlockDecision(
  blocks: SourceContentBlock[],
  images: SourceImageCandidate[],
  decision: AiBlockDecision
): AppliedBlockDecision {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const primaryChars = blocks
    .filter((b) => b.kind !== "supplement")
    .reduce((sum, b) => sum + b.charCount, 0);
  const totalChars = primaryChars || blocks.reduce((sum, b) => sum + b.charCount, 0);

  const validKeep = Array.from(new Set(decision.keepBlockIds.filter((id) => byId.has(id))));
  const dropNoise = Array.from(new Set(decision.dropNoiseIds.filter((id) => byId.has(id) && !validKeep.includes(id))));
  const dropDup = Array.from(new Set(decision.dropDuplicateIds.filter((id) => byId.has(id) && !validKeep.includes(id))));

  let chosenBlocks: SourceContentBlock[];
  let fallbackReason: string | undefined;

  if (validKeep.length === 0) {
    chosenBlocks = blocks.filter((b) => b.kind !== "supplement");
    if (chosenBlocks.length === 0) chosenBlocks = blocks;
    fallbackReason = "empty-keep-ids";
  } else {
    // Preserve original document order so reading flow is never scrambled.
    const keepSet = new Set(validKeep);
    chosenBlocks = blocks.filter((b) => keepSet.has(b.id));
    const keptChars = chosenBlocks.reduce((sum, b) => sum + b.charCount, 0);
    if (totalChars >= MIN_GUARD_TOTAL_CHARS && keptChars < totalChars * MIN_RETENTION_RATIO) {
      chosenBlocks = blocks.filter((b) => b.kind !== "supplement");
      if (chosenBlocks.length === 0) chosenBlocks = blocks;
      fallbackReason = `under-retention(${keptChars}/${totalChars})`;
    }
  }

  const imageTextMap = new Map<string, string>();
  const insertedImageIds: string[] = [];
  for (const item of decision.imageTexts) {
    if (item.useful === false) continue;
    const cleaned = item.text.trim();
    if (!cleaned) continue;
    imageTextMap.set(item.id, cleaned);
  }

  const imgIndexMap = new Map<string, number>();
  images.forEach((img, idx) => imgIndexMap.set(img.id, idx + 1));

  const renderedParts: string[] = [];
  const usedImageIds = new Set<string>();

  for (const block of chosenBlocks) {
    let blockText = block.text.replace(IMAGE_ANCHOR_RE, (_full, imgId: string) => {
      const ocrText = imageTextMap.get(imgId);
      if (!ocrText) return "";
      usedImageIds.add(imgId);
      const num = imgIndexMap.get(imgId) ?? usedImageIds.size;
      return `\n\n${formatImageTextBlock(num, ocrText)}\n\n`;
    });

    // Also attach images bound to this block via blockId if no explicit anchor existed in markdown.
    for (const img of images) {
      if (img.blockId === block.id && !usedImageIds.has(img.id) && imageTextMap.has(img.id)) {
        usedImageIds.add(img.id);
        const num = imgIndexMap.get(img.id) ?? usedImageIds.size;
        blockText = `${blockText.trim()}\n\n${formatImageTextBlock(num, imageTextMap.get(img.id)!)}`;
      }
    }

    const cleanedBlock = blockText.replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
    if (cleanedBlock) renderedParts.push(cleanedBlock);
  }

  // Append any remaining recognized images whose anchor block wasn't kept or didn't match.
  const trailingImages: string[] = [];
  for (const img of images) {
    if (usedImageIds.has(img.id)) continue;
    const ocrText = imageTextMap.get(img.id);
    if (!ocrText) continue;
    usedImageIds.add(img.id);
    const num = imgIndexMap.get(img.id) ?? usedImageIds.size;
    trailingImages.push(formatImageTextBlock(num, ocrText));
  }
  if (trailingImages.length > 0) {
    renderedParts.push(`## 页面图片文字\n\n${trailingImages.join("\n\n")}`);
  }

  for (const id of usedImageIds) insertedImageIds.push(id);

  return {
    text: renderedParts.join("\n\n").replace(/\n{3,}/gu, "\n\n").trim(),
    keptBlockIds: chosenBlocks.map((b) => b.id),
    droppedNoiseIds: fallbackReason ? [] : dropNoise,
    droppedDuplicateIds: fallbackReason ? [] : dropDup,
    insertedImageIds,
    ...(fallbackReason ? { fallbackReason } : {})
  };
}

export function stripImageAnchors(markdown: string): string {
  return markdown.replace(IMAGE_ANCHOR_RE, "").replace(/[ \t]+\n/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
}

function formatImageTextBlock(index: number, text: string): string {
  const lines = text.replace(/\r\n?/gu, "\n").trim().split("\n");
  return [`> **[图 ${index} 文字]**`, ...lines.map((line) => (line.trim() ? `> ${line}` : ">"))].join("\n");
}
