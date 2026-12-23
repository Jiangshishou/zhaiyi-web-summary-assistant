import { escapeHtml } from "./htmlEscape";
import { translateSubtitles } from "./runtimeClient";
import { renderKubaiIcon, renderTranslationLoadingIcon } from "./panelIcons";
import { formatTimestamp, getSubtitleSourceLanguage, isSubtitleTranslationTarget } from "./panelSubtitle";
import type { Settings, SourcePayload, SubtitleSegment, SubtitleTranslationTarget, TranslatedSubtitleSegment } from "../shared/types";

interface SubtitleTranslationState { targetLanguage: SubtitleTranslationTarget; segments: TranslatedSubtitleSegment[]; }
export interface SubtitleTransformOptions {
  root: ShadowRoot; getSource: () => SourcePayload | undefined; getSettings: () => Settings | undefined;
  renderContentPreservingScroll: (scrollTop: number) => void; flashActionSuccess: (action: string) => void; flashActionFailure: (action: string) => void;
}

export class SubtitleTransformController {
  private readonly opts: SubtitleTransformOptions;
  private translationState?: SubtitleTranslationState;
  private translationLoading = false;
  private translationEpoch = 0;

  constructor(options: SubtitleTransformOptions) { this.opts = options; }
  get translation(): SubtitleTranslationState | undefined { return this.translationState; }
  set translation(value: SubtitleTranslationState | undefined) { this.translationState = value; }

  renderActions(startIndex = 0): string {
    const segments = this.opts.getSource()?.segments ?? [];
    const targetLanguage = this.opts.getSettings()?.subtitleTranslationTarget ?? "zh-Hans";
    const sourceLanguage = segments.length ? getSubtitleSourceLanguage(segments) : targetLanguage;
    let i = startIndex;
    const idx = () => ` style="--dock-action-index: ${i++};"`;
    const primary = this.translationState
      ? `<button class="dock-action" data-action="open-translation-targets" type="button" aria-label="还原原文"${idx()}>${renderKubaiIcon("languages")}</button>`
      : sourceLanguage === targetLanguage ? ""
      : `<button class="dock-action ${this.translationLoading ? "loading" : ""}" data-action="translate-subtitles" type="button" aria-label="翻译"${idx()} ${this.translationLoading ? "disabled" : ""}>${this.translationLoading ? renderTranslationLoadingIcon() : renderKubaiIcon("languages")}</button>`;
    return `<div class="subtitle-actions" aria-label="字幕操作">${primary}<button class="dock-action" data-action="locate-subtitle" type="button" aria-label="跳到当前字幕"${idx()}>${renderKubaiIcon("locate-fixed")}</button></div>`;
  }

  renderView(activeIndex: number, fallbackText?: string): string {
    const segments = this.opts.getSource()?.segments, translated = this.translationState?.segments;
    if (!segments?.length) return `<section class="summary subtitle-view"><p class="subtitle-fallback">本缓存无时间戳，仅显示纯文本：</p><pre class="subtitle-plain">${escapeHtml(fallbackText || "")}</pre></section>`;
    const items = segments.map((s, i) => {
      const tr = translated?.[i]?.translatedText;
      const body = tr ? `<span class="subtitle-text subtitle-bilingual"><span class="subtitle-original">${escapeHtml(s.text)}</span><span class="subtitle-translated">${escapeHtml(tr)}</span></span>`
        : `<span class="subtitle-text subtitle-original">${escapeHtml(s.text)}</span>`;
      return `<li class="subtitle-item ${i === activeIndex ? "active" : ""}" data-seek="${s.start}" data-subtitle-index="${i}" ${i === activeIndex ? 'aria-current="true"' : ""}><span class="subtitle-time">${formatTimestamp(s.start)}</span>${body}</li>`;
    }).join("");
    return `<section class="summary subtitle-view"><ul class="subtitle-track">${items}</ul></section>`;
  }

  async translate(targetLanguage?: SubtitleTranslationTarget): Promise<void> {
    const source = this.opts.getSource(), segments = source?.segments;
    if (!segments?.length || this.translationLoading) return;
    const target = targetLanguage ?? this.opts.getSettings()?.subtitleTranslationTarget ?? "zh-Hans";
    if (!isSubtitleTranslationTarget(target) || getSubtitleSourceLanguage(segments) === target) return;
    const epoch = ++this.translationEpoch, scrollTop = this.opts.root.querySelector<HTMLElement>(".subtitle-view")?.scrollTop ?? 0;
    let failed = false;
    this.translationLoading = true;
    this.opts.renderContentPreservingScroll(scrollTop);
    try {
      const result = await translateSubtitles(source?.title || document.title, segments, target);
      if (epoch !== this.translationEpoch) return;
      this.translationState = result;
    } catch (error) {
      if (epoch !== this.translationEpoch) return;
      console.warn("[YouMind] subtitles: translation failed", error);
      failed = true;
    } finally {
      if (epoch === this.translationEpoch) {
        this.translationLoading = false;
        this.opts.renderContentPreservingScroll(scrollTop);
        if (this.translationState) this.opts.flashActionSuccess("open-translation-targets");
        else if (failed) this.opts.flashActionFailure("translate-subtitles");
      }
    }
  }

  visibleSourceSegments(): SubtitleSegment[] | undefined { return this.opts.getSource()?.segments; }
  visibleTranslatedSegments(): TranslatedSubtitleSegment[] | undefined { return this.translationState?.segments; }
  reset(): void { this.translationEpoch++; this.translationState = undefined; this.translationLoading = false; }
}
