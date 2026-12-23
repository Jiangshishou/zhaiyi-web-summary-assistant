import { extractReadableDocument, isDashboardDocument } from "./extract";
import { classifySourcePage } from "./sourcePlatform";
import { extractVideoTranscript } from "./transcripts";
import type { SourceExtractionStage, SourcePayload } from "../shared/types";

const STABILIZATION_DELAY_MS = 350, STABILIZATION_QUIET_MS = 80, STABILIZATION_MIN_GROWTH = 200, STABILIZATION_SKIP_MIN_TEXT_LEN = 1500, MAX_STABILIZATION_ROUNDS = 2;
const isConfidentReadable = (s: SourcePayload) => !s.extractionDiagnostics?.lowConfidence && s.text.length >= STABILIZATION_SKIP_MIN_TEXT_LEN;

export async function extractCurrentSource(options?: { stabilize?: boolean }): Promise<SourcePayload> {
  const pageUrl = location.href, classification = classifySourcePage(pageUrl);
  if (classification.transcriptCandidate) {
    try {
      const source = await extractVideoTranscript(document, pageUrl, classification);
      if (source) return source;
      return buildFallbackSource(pageUrl, { id: "transcript", status: "failed", label: "字幕获取", detail: "没有取到字幕。" });
    } catch (error) {
      console.warn("[YouMind] transcript extraction failed", pageUrl, error);
      return buildFallbackSource(pageUrl, { id: "transcript", status: "failed", label: "字幕获取", detail: error instanceof Error ? error.message : String(error) });
    }
  }
  const readable = await extractReadableDocument(document, pageUrl);
  if (!options?.stabilize || isConfidentReadable(readable)) return readable;
  if (!isDashboardDocument(document)) {
    // Allow one brief settle window for hydrated SPA / forum pages that initially returned sparse text.
    if (readable.text.length < 220 || readable.extractionDiagnostics?.lowConfidence) {
      const target = document.body ?? document.documentElement;
      if (await waitForDomMutationOrTimeout(target, STABILIZATION_DELAY_MS, STABILIZATION_QUIET_MS)) {
        const retried = await extractReadableDocument(document, pageUrl);
        if (retried.text.length > readable.text.length + 80) return retried;
      }
    }
    return readable;
  }
  let stable = readable, prevLen = stable.text.length, rounds = 0;
  const target = document.body ?? document.documentElement;
  for (; rounds < MAX_STABILIZATION_ROUNDS; rounds++) {
    if (!(await waitForDomMutationOrTimeout(target, STABILIZATION_DELAY_MS, STABILIZATION_QUIET_MS))) { rounds++; break; }
    stable = await extractReadableDocument(document, pageUrl);
    if (stable.text.length - prevLen < STABILIZATION_MIN_GROWTH) { rounds++; break; }
    prevLen = stable.text.length;
  }
  if (isConfidentReadable(stable)) return stable;
  const raw = typeof document.body?.innerText === "string" ? document.body.innerText : document.body?.textContent ?? document.documentElement?.textContent ?? "";
  const visible = raw.replace(/\r\n?/gu, "\n").split("\n").map((l) => l.replace(/[ \t\f\v]+/gu, " ").trim()).filter(Boolean).join("\n\n");
  const stableNorm = stable.text.replace(/[#*\n\s]+/gu, " ").toLowerCase();
  const visibleDiff = visible.split("\n").filter((line) => line.trim() && !stableNorm.includes(line.replace(/\s+/gu, " ").toLowerCase())).join("\n");
  if (visibleDiff.length <= 20) return stable;
  const supplement = `\n\n[页面可见文本补充]\n${visible}`;
  const dashboardStage: SourceExtractionStage = {
    id: "csr-dashboard", status: "warning", label: "图表页", detail: "检测到图表页面，正文可能不完整，已重新读取并补充可见文字",
    facts: [
      { label: "稳定化轮数", value: String(rounds) }, { label: "首次长度", value: String(readable.text.length) },
      { label: "稳定后长度", value: String(stable.text.length) }, { label: "可见文本补充", value: "是" }
    ]
  };
  return {
    ...stable, text: stable.text + supplement, sourceMarkdown: (stable.sourceMarkdown ?? stable.text) + supplement,
    extractionDiagnostics: { lowConfidence: true, stages: [...(stable.extractionDiagnostics?.stages ?? []), dashboardStage] }
  };
}

function waitForDomMutationOrTimeout(target: Node | null, maxDelayMs: number, quietMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (!target || typeof MutationObserver !== "function") { setTimeout(() => resolve(true), maxDelayMs); return; }
    let settled = false, mutated = false, quietTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => { if (settled) return; settled = true; clearTimeout(maxTimer); clearTimeout(quietTimer); observer.disconnect(); resolve(mutated); };
    const observer = new MutationObserver(() => { mutated = true; clearTimeout(quietTimer); quietTimer = setTimeout(finish, quietMs); });
    const maxTimer = setTimeout(finish, maxDelayMs);
    observer.observe(target, { childList: true, subtree: true, characterData: true });
  });
}

async function buildFallbackSource(pageUrl: string, transcriptStage: SourceExtractionStage): Promise<SourcePayload> {
  const readable = await extractReadableDocument(document, pageUrl);
  const stages = readable.extractionDiagnostics?.stages ?? [], truncation = stages.find((s) => s.id === "truncation");
  return {
    ...readable, sourceKind: "fallback",
    extractionDiagnostics: {
      lowConfidence: true,
      stages: [
        transcriptStage, ...stages.filter((s) => s.id !== "truncation"),
        { id: "fallback", status: "warning", label: "退回正文", detail: "没有可用的视频字幕，已改用页面正文；可能包含视频简介、播放器或推荐内容。" },
        ...(truncation ? [truncation] : [])
      ]
    }
  };
}
