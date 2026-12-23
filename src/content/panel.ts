import { extractCurrentSource } from "./source";
import { createPanelRequestId, elapsedMs, fullChainSourceRoute, FullChainTracer } from "./fullChainTrace";
import { PanelGeometryController } from "./panelGeometry";
import { ProviderModelMenuController } from "./providerModelMenu";
import { SubtitleTransformController } from "./subtitleTransform";
import { resolveTheme } from "./theme";
import { LiquidGlassBridge } from "./liquidGlassBridge";
import { setTrustedInnerHTML } from "./trustedHtml";
import { escapeAttribute, escapeHtml } from "./htmlEscape";
import { classifySourcePage } from "./sourcePlatform";
import { attachButtonWithInstantFeedback } from "./buttonFeedback";
import { animatePanelClose, animatePanelOpen, resolveDragBounds, stopPanelAnimation } from "./springAnimations";
import {
  clearPageCache, clearPageCaches, fetchSourceBinary, generateSummary, getCommandShortcuts, getPageCache,
  getPanelBootstrap, getPanelState, getProviders, getSettings, openExtensionShortcuts, probeDeepSeekWeb,
  savePanelState, saveProviders, saveSettings
} from "./runtimeClient";
import { buildMarkdownFilename, formatSummaryMarkdown, stripOverviewLabel } from "./panelSummary";
import { SummaryStreamAssembler } from "./summaryStreamAssembler";
import { buildSrtFilename, formatSubtitlePlainText, formatSubtitleSrt, formatTimestamp, isSubtitleTranslationTarget, isTranscriptSource } from "./panelSubtitle";
import { renderMarkdown } from "./markdownRenderer";
import { addCustomProviderDraft, createDeepSeekWebProviderConfig, isProviderId, panelVisibleModels, providerLabel, providerModelListHeight, sanitizePanelProviders, ProviderDraftEdit } from "./providerSettingsEditor";
import { panelCss, SETTINGS_EXIT_MS, SOURCE_TEXT_VIEW_ENTER_MS, SOURCE_TEXT_VIEW_EXIT_MS, STREAM_NODE_ENTER_MS } from "./panelCss";
import { clamp, clearMotionAttribute, cssEscape, prefersReducedMotion, writeClipboard } from "./panelDom";
import { resolveCoverDataUrl } from "./coverFallback";
import { triggerFileDownload } from "./fileDownload";
import { resolveSourceTextExport } from "./sourceTextExport";
import { readPageMeta } from "./sourcePayload";
import { bindKubaiHoverMotion } from "./kubaiMotion";
import { KUBAI_ICONS, type KubaiIconName, renderActionIcon, renderDockStatusRing, renderEmptyCoverArt, renderKubaiIcon, renderStreamingSparkle, renderSummaryStarIcon } from "./panelIcons";
import { mountToaster, setToastBottomOffset, showToast } from "./toastHost";
import { applyNoTranslate } from "./noTranslate";
import { renderActiveIndicator, renderPanelSwitch, renderSegmentedControl, renderSettingsSelect, syncSegmentedControlIndicator } from "./panelFormControls";
import { createCascadeMenuController, type CascadeMenuController } from "./cascadeSafeZone";
import { createLoadingGate, type LoadingGate } from "./loadingGate";
import { formatModelDisplayLabels } from "./modelLabelEllipsis";
import { attachOverlayDismissOnExternalScroll } from "./overlayPosition";
import { bindIconTooltipGroup, detachAllFloatingMenuListeners, detachFloatingMenuListeners, handleDetailsMenuKeydown, positionFloatingDetailsMenu, syncOverflowAttributes, syncScrollFadeAttributes, trapFocusInContainer } from "./panelInteractions";
import { scrollPageTextIntoView } from "./sourceJump";
import { TimelineMatcher } from "./timelineMatcher";
import { buildPanelProviderDiagnostics, formatUserVisibleDiagnosticPackage } from "./panelDiagnostics";
import { defaultThinkingLevelForModel, thinkingOptionsForModel, type ThinkingOption } from "./modelThinkingOptions";
import { sourceDiagnosticsNeedAttention } from "../shared/sourceStatus";
import { SUMMARY_SHORTCUT_COMMAND } from "../shared/browserCommands";
import { formatCharacterCount } from "../shared/numberFormat";
import { hasMeaningfulSummary, mergeSummaryWithMeaningfulFallback } from "../shared/summaryQuality";
import { normalizeCacheUrl } from "../shared/storage";
import type { SummaryStreamChunkProgress } from "../shared/summaryStreamEvents";
import { DEEPSEEK_WEB_MODELS, DEEPSEEK_WEB_PROVIDER_ID, DEEPSEEK_WEB_PROVIDER_LABEL } from "../shared/deepseekWeb";
import type { ModelInfo, ModelThinkingLevel, PageCache, PanelState, ProviderId, ProviderSettings, Settings, SourcePayload, SummaryCachePolicy, SummaryPoint, SummaryResult, SummarySection, ThemeMode } from "../shared/types";

export { buildMarkdownFilename, formatSummaryMarkdown } from "./panelSummary";

type PanelStatus = "idle" | "extracting" | "generating" | "ready" | "error";
type PanelView = "content" | "settings";
type ContentView = "summary" | "subtitle";
type DataFeedbackKind = "current-cache" | "all-cache";
type ProbeState = "loading" | "success" | "failure";
interface PanelOpenOptions { animate?: boolean; }
interface GenerateSummaryForSourceOptions { cachePolicy?: SummaryCachePolicy; preserveExistingSummary?: boolean; }

const MENU_CLOSE_MS = 120, DOCK_HIDE_THRESHOLD = 24, DOCK_SCROLL_IDLE_MS = 450, CHROME_COLLAPSE_HEIGHT = 90, MD_CACHE_LIMIT = 32;
const DOCK_EASE_SMOOTH = "cubic-bezier(0.22, 1, 0.36, 1)", DOCK_EASE_EXPAND = "cubic-bezier(0.22, 1.24, 0.36, 1)";
const DOCK_EXPAND_MS = 340, DOCK_RESIZE_MS = 260, DOCK_COLLAPSE_MS = 240, DOCK_SCROLL_HIDE_MS = 200, DOCK_SCROLL_SHOW_MS = 290;
const DOCK_ACTION_STEP_MS = 28, DOCK_ACTION_CAP_MS = 72, DOCK_EXIT_CAP_MS = 45;
const CLEAR_ALL_POPCONFIRM_HTML = `<div class="panel-popconfirm open" role="alertdialog" aria-modal="false" aria-labelledby="ym-clear-all-title" aria-describedby="ym-clear-all-desc"><p class="panel-popconfirm-title" id="ym-clear-all-title">清除全部摘要？</p><p class="panel-popconfirm-desc" id="ym-clear-all-desc">这一页之外的摘要和正文都会被删除，无法恢复。</p><div class="panel-popconfirm-actions"><button class="panel-popconfirm-cancel" data-action="cancel-clear-summary-cache" type="button">取消</button><button class="panel-popconfirm-confirm" data-action="confirm-clear-summary-cache" type="button">清除</button></div></div>`;

const mdRenderCache = new Map<string, string>();
let sharedTemplate: HTMLTemplateElement | undefined;
let cachedNavIconNode: Element | undefined;

function cloneNavIcon(): Node {
  if (!cachedNavIconNode || cachedNavIconNode.ownerDocument !== document) {
    const t = sharedTemplate && sharedTemplate.ownerDocument === document ? sharedTemplate : (sharedTemplate = document.createElement("template"));
    setTrustedInnerHTML(t, renderKubaiIcon("navigation"));
    cachedNavIconNode = t.content.firstElementChild as Element;
  }
  return cachedNavIconNode.cloneNode(true);
}

function renderMarkdownCached(raw: string): string {
  const hit = mdRenderCache.get(raw);
  if (hit !== undefined) { mdRenderCache.delete(raw); mdRenderCache.set(raw, hit); return hit; }
  const html = renderMarkdown(raw);
  if (mdRenderCache.size >= MD_CACHE_LIMIT) { const k = mdRenderCache.keys().next().value; if (k !== undefined) mdRenderCache.delete(k); }
  mdRenderCache.set(raw, html);
  return html;
}

export class YouMindSummaryPanel {
  readonly element: HTMLElement;
  private liquidGlass?: LiquidGlassBridge;
  private readonly root: ShadowRoot;
  private settings?: Settings;
  private providers?: ProviderSettings;
  private cache?: PageCache;
  private status: PanelStatus = "idle";
  private error = "";
  private summaryRequestId?: string;
  private isStreaming = false;
  private panelView: PanelView = "content";
  private activeView: ContentView = "summary";
  private lastSummaryScrollTop = 0;
  private lastSubtitleScrollTop = 0;
  private lastSourceTextScrollTop = 0;
  private trackedVideo?: HTMLVideoElement;
  private commandShortcuts: Record<string, string> = {};
  private sourceTextViewOpen = false;
  private readonly summaryStream = new SummaryStreamAssembler();
  private readonly fullChain = new FullChainTracer();
  private readonly deepseekProbeGate: LoadingGate;
  private kubaiMotion?: { stopAll(): void; destroy(): void };
  private readonly geometry: PanelGeometryController;
  private readonly providerModelMenu: ProviderModelMenuController;
  private readonly subtitleTransform: SubtitleTransformController;
  private readonly caches = {
    timers: new Map<string, number>(), work: new Map<string, Promise<void>>(),
    visibleKeys: new Set<string>(), collapsedGroups: new Set<string>(), covers: new Map<string, string | null>(),
    streamText: new WeakMap<HTMLElement, string>(), secRefs: new WeakMap<HTMLElement, SummarySection>(),
    ptRefs: new WeakMap<HTMLElement, SummaryPoint>(), childUl: new WeakMap<HTMLElement, HTMLElement>(),
    genPromise: undefined as Promise<void> | undefined, matcher: undefined as TimelineMatcher | undefined,
    matcherSource: undefined as PageCache["source"] | undefined
  };
  private readonly st = {
    mounted: false, toasterMounted: false, docResizeBound: false, rootEventsBound: false, shortcutBound: false,
    summaryChromeHidden: false, savedContentChromeHidden: false, closeSessionId: 0, streamSessionId: 0, overlayEpoch: 0, sourceRefreshSessionId: 0,
    dockDelta: 0, dockMorphAnim: undefined as Animation | undefined, dockScrollAnim: undefined as Animation | undefined, dockItemAnims: [] as Animation[], topAction: undefined as "refresh" | undefined,
    settingsSaveFeedback: false, settingsDataFeedback: undefined as DataFeedbackKind | undefined,
    settingsEntering: false, settingsExiting: false, contentViewEntering: false, sourceTextViewEntering: false,
    tabNavDir: undefined as "forward" | "backward" | undefined, tabRect: undefined as { left: number; width: number } | undefined,
    probeInFlight: false, probeFeedback: undefined as ProbeState | undefined, sourceRefresh: undefined as ProbeState | undefined,
    summaryRefreshing: false, panelClosed: false, popconfirmOpen: false,
    detachPopScroll: undefined as (() => void) | undefined, detachPopPointer: undefined as (() => void) | undefined
  };
  private readonly sub = { activeIndex: -1, activeEl: undefined as HTMLElement | undefined, items: undefined as HTMLElement[] | undefined, lastManualScrollAt: 0, autoScrolling: false };
  private readonly diag = { open: false, epoch: 0, text: "", returnFocus: undefined as HTMLElement | undefined };
  private readonly cascade = { ctrl: undefined as CascadeMenuController | undefined, providerId: undefined as ProviderId | undefined, closing: false };

  constructor(element?: HTMLElement) {
    this.element = element ?? document.createElement("ym-summary-panel");
    this.root = this.element.shadowRoot ?? this.element.attachShadow({ mode: "open" });
    applyNoTranslate(this.element);
    this.deepseekProbeGate = createLoadingGate({
      delayMs: 300, minShowMs: 500,
      onVisibleChange: (v) => {
        if (v) this.st.probeFeedback = "loading";
        else if (this.st.probeFeedback === "loading") this.st.probeFeedback = undefined;
        else return;
        this.syncProbeButton();
      }
    });
    this.geometry = new PanelGeometryController({
      element: this.element, root: this.root,
      onPersist: () => void savePanelState(location.hostname, { left: this.element.offsetLeft, top: this.element.offsetTop, collapsed: false }),
      onResize: () => {
        if (this.panelView === "settings") { const sp = this.q(".panel-settings"); if (sp) syncSegmentedControlIndicator(sp); this.providerModelMenu.reposition(); }
        else this.syncTabsIndicator(false);
        this.syncToastBottomOffset();
      }
    });
    const hostAccess = { getProviders: () => this.providers, setProviders: (p: ProviderSettings) => { this.providers = p; }, readPanelProviders: (fb: ProviderSettings) => this.readPanelProviders(fb) };
    this.providerModelMenu = new ProviderModelMenuController({
      root: this.root, ...hostAccess, getSettings: () => this.settings, setSettings: (s) => { this.settings = s; },
      renderSettingsInPlace: (top) => this.renderSettingsInPlace(top), isPanelOpen: () => this.isOverlayHostOpen(),
      draftEdits: new ProviderDraftEdit({ ...hostAccess, savePanelSettings: (opts) => void this.savePanelSettings(opts) })
    });
    this.subtitleTransform = new SubtitleTransformController({
      root: this.root, getSource: () => this.cache?.source, getSettings: () => this.settings,
      renderContentPreservingScroll: (top) => this.renderContentPreservingScroll(top),
      flashActionSuccess: (a) => this.flashActionFeedback(a, "success"), flashActionFailure: (a) => this.flashActionFeedback(a, "failure")
    });
  }

  private q<T extends HTMLElement = HTMLElement>(s: string): T | null { return this.root.querySelector<T>(s); }
  private qa<T extends HTMLElement = HTMLElement>(s: string): NodeListOf<T> { return this.root.querySelectorAll<T>(s); }
  private setTimer(key: string, ms: number, fn: () => void): void { this.clearTimer(key); this.caches.timers.set(key, window.setTimeout(() => { this.caches.timers.delete(key); fn(); }, ms)); }
  private clearTimer(...keys: string[]): void { for (const k of keys) { const id = this.caches.timers.get(k); if (id !== undefined) { window.clearTimeout(id); this.caches.timers.delete(k); } } }
  private exitAnimated(el: HTMLElement | null | undefined, cls: string, ms: number, key: string, done: () => void, immediate = false): void {
    if (immediate || !el || prefersReducedMotion()) { done(); return; }
    el.classList.remove("entering", "open"); el.classList.add(cls); this.setTimer(key, ms, done);
  }
  private canRenderSummaryPreview(): boolean { return this.panelView === "content" && this.activeView === "summary" && !this.sourceTextViewOpen; }
  private isSourceTextVisible(): boolean { return this.panelView === "content" && this.sourceTextViewOpen && Boolean(this.cache?.source); }
  private isOverlayHostOpen(): boolean {
    if (this.element.getAttribute("data-closing") === "true") return false;
    return this.element.isConnected ? this.element.getAttribute("data-open") === "true" : this.element.getAttribute("data-open") !== "false";
  }
  private clearSummaryRefreshing(): void {
    this.st.summaryRefreshing = false;
    this.syncSummaryRefreshingUi();
  }

  private startSummaryRefreshing(): void {
    this.st.summaryRefreshing = true;
    this.syncSummaryRefreshingUi();
  }

  private getSummaryRefreshStatusText(): string {
    return this.summaryStream.previewChunkProgress ? formatChunkProgressText(this.summaryStream.previewChunkProgress) : "重新生成中…";
  }

  private getSourceRefreshStatusText(): string {
    return "重新读取中…";
  }

  private getActiveDockStatusText(): string | undefined {
    if (this.panelView !== "content" || this.st.panelClosed) return undefined;
    if (this.isSourceTextVisible()) return this.st.sourceRefresh === "loading" ? this.getSourceRefreshStatusText() : undefined;
    if (!this.st.summaryRefreshing || !this.canRenderSummaryPreview() || !this.cache?.summary || this.status === "error") return undefined;
    const summaryEl = this.q(".summary");
    if (summaryEl?.classList.contains("summary-stream-overview")) return undefined;
    return this.getSummaryRefreshStatusText();
  }

  private isDockStatusExpanded(): boolean {
    return Boolean(this.getActiveDockStatusText());
  }

  private cancelDockItemAnimations(): void {
    for (const a of this.st.dockItemAnims) { try { a.cancel(); } catch { /* idle */ } }
    this.st.dockItemAnims = [];
  }

  private trackDockItemAnim(anim: Animation): void {
    this.st.dockItemAnims.push(anim);
    const clear = () => { const i = this.st.dockItemAnims.indexOf(anim); if (i >= 0) this.st.dockItemAnims.splice(i, 1); };
    anim.onfinish = clear; anim.oncancel = clear;
  }

  private cancelDockMorphAnimations(): void {
    try { this.st.dockMorphAnim?.cancel(); } catch { /* idle */ }
    this.st.dockMorphAnim = undefined;
    this.cancelDockItemAnimations();
  }

  private cancelDockScrollAnimation(dock?: HTMLElement | null): void {
    try { this.st.dockScrollAnim?.cancel(); } catch { /* idle */ }
    this.st.dockScrollAnim = undefined;
    this.cancelDockItemAnimations();
    (dock ?? this.q<HTMLElement>(".floating-action-dock"))?.style.removeProperty("overflow");
  }

  private setDockScrollHidden(hidden: boolean): void {
    const panel = this.q(".panel"), dock = this.q<HTMLElement>(".floating-action-dock");
    if (!panel || !dock) return;
    const wasHidden = panel.classList.contains("dock-hidden");
    const reduced = prefersReducedMotion();
    const canAnim = !reduced && typeof dock.animate === "function";
    const buttons = Array.from(dock.querySelectorAll<HTMLElement>(".dock-actions-wing .dock-action"));

    if (hidden) {
      if (wasHidden) return;
      const fromW = dock.getBoundingClientRect().width;
      const currentOp = Number.parseFloat(getComputedStyle(dock).opacity) || 1;
      const btnOps = buttons.map((b) => Number.parseFloat(getComputedStyle(b).opacity) || 1);
      this.cancelDockMorphAnimations();
      this.cancelDockScrollAnimation(dock);
      panel.classList.add("dock-hidden");
      this.syncToastBottomOffset();
      if (canAnim && fromW > 40) {
        dock.style.overflow = "hidden";
        const anim = dock.animate(
          [
            { width: `${fromW}px`, transform: "translate3d(0, 0, 0)", opacity: currentOp, visibility: "visible" },
            { width: "36px", transform: "translate3d(10px, 0, 0)", opacity: 0, visibility: "visible" }
          ],
          { duration: DOCK_SCROLL_HIDE_MS, easing: "cubic-bezier(0.4, 0, 1, 1)" }
        );
        this.st.dockScrollAnim = anim;
        const n = buttons.length, exitStep = n > 1 ? DOCK_EXIT_CAP_MS / (n - 1) : 0;
        buttons.forEach((btn, i) => {
          if (typeof btn.animate !== "function") return;
          const delay = Math.round(i * exitStep);
          const dur = Math.max(80, Math.round(DOCK_SCROLL_HIDE_MS * 0.55) - Math.round(delay * 0.35));
          const ba = btn.animate(
            [
              { opacity: btnOps[i], transform: "translate3d(0, 0, 0) scale(1)" },
              { opacity: 0, transform: "translate3d(6px, 0, 0) scale(0.92)" }
            ],
            { duration: dur, delay, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }
          );
          this.st.dockItemAnims.push(ba);
        });
        const cleanup = () => {
          if (this.st.dockScrollAnim === anim) {
            this.st.dockScrollAnim = undefined;
            this.cancelDockItemAnimations();
            dock.style.removeProperty("overflow");
          }
        };
        anim.onfinish = cleanup; anim.oncancel = cleanup;
      }
      return;
    }

    if (!wasHidden) return;
    const currentW = dock.getBoundingClientRect().width;
    const currentOp = Number.parseFloat(getComputedStyle(dock).opacity) || 0;
    this.cancelDockScrollAnimation(dock);
    panel.classList.remove("dock-hidden");
    this.syncToastBottomOffset();
    const targetW = dock.getBoundingClientRect().width;
    if (canAnim && targetW > 40) {
      const startW = currentOp < 0.05 || currentW <= 1 ? 36 : Math.min(currentW, targetW);
      dock.style.overflow = "hidden";
      const anim = dock.animate(
        [
          { width: `${startW}px`, transform: "translate3d(10px, 0, 0)", opacity: Math.max(0, currentOp) },
          { width: `${targetW}px`, transform: "translate3d(0, 0, 0)", opacity: 1 }
        ],
        { duration: DOCK_SCROLL_SHOW_MS, easing: DOCK_EASE_SMOOTH }
      );
      this.st.dockScrollAnim = anim;
      const cleanup = () => { if (this.st.dockScrollAnim === anim) { this.st.dockScrollAnim = undefined; dock.style.removeProperty("overflow"); } };
      anim.onfinish = cleanup; anim.oncancel = cleanup;

      const n = buttons.length, effStep = n > 1 ? Math.min(DOCK_ACTION_STEP_MS, DOCK_ACTION_CAP_MS / (n - 1)) : 0;
      buttons.forEach((btn, i) => {
        if (typeof btn.animate !== "function") return;
        const delay = Math.round((n - 1 - i) * effStep) + 24;
        this.trackDockItemAnim(btn.animate(
          [
            { opacity: 0, transform: "translate3d(8px, 0, 0) scale(0.92)" },
            { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" }
          ],
          { duration: 200, delay, easing: DOCK_EASE_SMOOTH, fill: "backwards" }
        ));
      });
    }
  }

  private syncFloatingDockStatus(statusText: string | null = this.getActiveDockStatusText() ?? null): void {
    const dock = this.q<HTMLElement>(".floating-action-dock");
    if (!dock) return;
    const panel = this.q(".panel"), expanded = Boolean(statusText), wasExpanded = dock.classList.contains("is-expanded-status");
    const wasHidden = Boolean(panel?.classList.contains("dock-hidden"));
    const fromW = wasHidden ? 0 : dock.getBoundingClientRect().width;
    this.cancelDockMorphAnimations();

    if (expanded && statusText) {
      if (wasHidden) {
        this.clearTimer("dockHide"); this.st.dockDelta = 0; this.cancelDockScrollAnimation(dock);
        panel?.classList.remove("dock-hidden"); this.syncToastBottomOffset();
      }
      const existingWing = dock.querySelector<HTMLElement>(".dock-status-wing");
      const prevText = existingWing?.querySelector<HTMLElement>(".dock-status-text")?.textContent;
      dock.classList.add("is-expanded-status");
      dock.setAttribute("aria-label", "浮窗状态与操作");
      if (existingWing) {
        const textEl = existingWing.querySelector<HTMLElement>(".dock-status-text");
        if (textEl && textEl.textContent !== statusText) textEl.textContent = statusText;
      } else {
        const anchor = dock.querySelector(".dock-actions-wing") ?? dock.firstChild;
        const track = this.createElementFromHtml(`<span class="dock-status-track"><span class="dock-status-wing" role="status" aria-live="polite">${renderDockStatusRing()}<span class="dock-status-text">${escapeHtml(statusText)}</span></span><span class="dock-status-divider" aria-hidden="true"></span></span>`);
        dock.insertBefore(track, anchor);
      }
      if (!wasExpanded) {
        this.clearTimer("dockHide"); this.st.dockDelta = 0; panel?.classList.remove("dock-hidden"); this.syncToastBottomOffset();
      }
      const toW = dock.getBoundingClientRect().width;
      const reduced = prefersReducedMotion();
      if (typeof dock.animate === "function") {
        if (reduced) {
          if (!wasExpanded) {
            const wing = dock.querySelector<HTMLElement>(".dock-status-wing");
            if (wing && typeof wing.animate === "function") this.trackDockItemAnim(wing.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "linear" }));
          }
        } else if (toW > 0 && fromW > 0 && Math.abs(toW - fromW) >= 1 && (!wasExpanded || prevText !== statusText)) {
          const anim = dock.animate([{ width: `${fromW}px` }, { width: `${toW}px` }], {
            duration: wasExpanded ? DOCK_RESIZE_MS : DOCK_EXPAND_MS,
            easing: wasExpanded ? DOCK_EASE_SMOOTH : DOCK_EASE_EXPAND
          });
          this.st.dockMorphAnim = anim;
          const clearM = () => { if (this.st.dockMorphAnim === anim) this.st.dockMorphAnim = undefined; };
          anim.onfinish = clearM; anim.oncancel = clearM;
          if (!wasExpanded) {
            const parts: Array<[HTMLElement | null, number, number, number]> = [
              [dock.querySelector<HTMLElement>(".dock-status-divider"), 20, 4, 160],
              [dock.querySelector<HTMLElement>(".dock-status-text"), 55, 8, 210],
              [dock.querySelector<HTMLElement>(".dock-status-ring"), 85, 8, 210]
            ];
            for (const [el, delay, x, dur] of parts) {
              if (!el || typeof el.animate !== "function") continue;
              this.trackDockItemAnim(el.animate(
                [{ opacity: 0, transform: `translate3d(${x}px, 0, 0)` }, { opacity: 1, transform: "translate3d(0, 0, 0)" }],
                { duration: dur, delay, easing: DOCK_EASE_SMOOTH, fill: "backwards" }
              ));
            }
          }
        }
      }
    } else {
      dock.classList.remove("is-expanded-status");
      dock.setAttribute("aria-label", "浮窗操作");
      dock.querySelector(".dock-status-track")?.remove();
      dock.querySelector(".dock-status-wing")?.remove();
      dock.querySelector(".dock-status-divider")?.remove();
      const toW = dock.getBoundingClientRect().width;
      if (wasExpanded && !wasHidden && !prefersReducedMotion() && typeof dock.animate === "function" && fromW > 0 && toW > 0 && fromW - toW >= 1) {
        const anim = dock.animate([{ width: `${fromW}px` }, { width: `${toW}px` }], { duration: DOCK_COLLAPSE_MS, easing: DOCK_EASE_SMOOTH });
        this.st.dockMorphAnim = anim;
        const clearM = () => { if (this.st.dockMorphAnim === anim) this.st.dockMorphAnim = undefined; };
        anim.onfinish = clearM; anim.oncancel = clearM;
      }
    }
  }

  private syncSummaryRefreshingUi(): void {
    const busy = this.st.summaryRefreshing && !this.st.panelClosed;
    const refreshBtn = this.q<HTMLButtonElement>("[data-action='refresh']");
    if (refreshBtn) {
      refreshBtn.classList.toggle("is-busy", busy);
      if (busy) refreshBtn.setAttribute("aria-busy", "true");
      else refreshBtn.removeAttribute("aria-busy");
    }
    const summaryEl = this.q(".summary");
    const showOnSummary = Boolean(busy && this.canRenderSummaryPreview() && this.cache?.summary && this.status !== "error" && summaryEl && !summaryEl.classList.contains("summary-stream-overview"));
    if (summaryEl) summaryEl.classList.toggle("is-refreshing", showOnSummary);
    if (showOnSummary) this.ensureSummaryActionRailInPlace();
    this.syncFloatingDockStatus(showOnSummary ? this.getSummaryRefreshStatusText() : (this.getActiveDockStatusText() ?? null));
  }

  appendStreamChunk(chunk: string, requestId?: string): void {
    if (!this.isStreaming) return;
    // INV-SM-08: Reject empty/missing/mismatched requestId whenever an active summaryRequestId is tagged.
    if (this.summaryRequestId ? (!requestId || requestId !== this.summaryRequestId) : Boolean(requestId)) return;

    const update = this.summaryStream.append(chunk);
    if (update.kind === "none") return;
    if (this.st.summaryRefreshing && update.kind !== "chunk-progress" && (update.kind !== "event-overview" || Boolean(update.overview))) this.clearSummaryRefreshing();
    if (!this.isOpen()) return;
    if (update.kind === "chunk-progress" && this.st.summaryRefreshing) { this.syncSummaryRefreshingUi(); return; }
    if (!this.canRenderSummaryPreview()) return;

    let handled = false;
    if (update.kind === "final" || update.kind === "json-summary") {
      handled = (this.updateVisibleSummaryContent(update.summary) && (this.q(".summary-tree-loading")?.remove(), true)) || this.replaceVisibleSummaryInPlace(update.summary, false);
    } else if (update.kind === "draft") {
      handled = this.updateVisibleSummaryContent(update.draft) || this.replaceVisibleSummaryInPlace(update.draft, true);
    } else if (update.kind === "chunk-progress") {
      const el = this.q(".summary-stream-overview.summary-stream-pending .overview-text");
      if (el) {
        const text = formatChunkProgressText(update.progress);
        if (el.textContent !== text) el.textContent = text;
        const summaryEl = el.closest(".summary");
        if (summaryEl && !summaryEl.querySelector(".summary-tree-loading")) {
          const loading = document.createElement("div"); loading.className = "summary-tree-loading";
          setTrustedInnerHTML(loading, renderStreamingSparkle()); summaryEl.appendChild(loading);
        }
        handled = true;
      }
    } else if (update.kind === "partial-overview" || update.overview) {
      handled = this.updateStreamingOverviewInPlace(update.overview);
    }
    if (!handled) this.renderContentPreservingScroll();
  }

  private resetSummaryStreamState(): void {
    this.isStreaming = false;
    this.clearSummaryRefreshing(); this.summaryStream.reset(); this.summaryRequestId = undefined;
  }

  private updateStreamingOverviewInPlace(overview: string): boolean {
    const overviewText = this.q(".summary-stream-overview .overview-text");
    if (!overviewText) return false;
    overviewText.textContent = stripOverviewLabel(overview);
    const summaryEl = overviewText.closest(".summary");
    if (summaryEl?.classList.contains("summary-stream-pending")) {
      summaryEl.classList.remove("summary-stream-pending"); summaryEl.removeAttribute("role"); summaryEl.removeAttribute("aria-label");
      if (!summaryEl.querySelector(".summary-tree-loading")) {
        const loading = document.createElement("div"); loading.className = "summary-tree-loading";
        // INV-EX-05: Route HTML injection through setTrustedInnerHTML (no raw .innerHTML).
        setTrustedInnerHTML(loading, renderStreamingSparkle()); summaryEl.appendChild(loading);
      }
    }
    return true;
  }

  private updateVisibleSummaryContent(summary: SummaryResult): boolean {
    const summaryEl = this.q(".summary");
    if (!summaryEl || summaryEl.classList.contains("summary-stream-overview")) return false;
    const overviewText = summaryEl.querySelector<HTMLElement>(".overview-text"), tree = summaryEl.querySelector<HTMLElement>(".tree");
    if (!overviewText || !tree) return false;
    const nextOverview = stripOverviewLabel(summary.overview).trim() || "正在生成…";
    if (overviewText.textContent !== nextOverview) overviewText.textContent = nextOverview;
    this.syncStreamingSections(tree, summary.sections.filter((s) => s.points.length > 0));
    return true;
  }

  private replaceVisibleSummaryInPlace(summary: SummaryResult, showLoadingFooter = false): boolean {
    const summaryEl = this.q(".summary");
    if (!summaryEl || !this.canRenderSummaryPreview()) return false;
    const scrollTop = summaryEl.scrollTop;
    summaryEl.className = "summary"; summaryEl.removeAttribute("role"); summaryEl.removeAttribute("aria-label");
    const sections = summary.sections.filter((s) => s.points.length > 0);
    const shell = document.createElement("div"); shell.className = "summary-shell";
    const ov = document.createElement("div"); ov.className = "overview";
    const ovText = document.createElement("div"); ovText.className = "overview-text";
    ovText.textContent = this.isStreaming ? (stripOverviewLabel(summary.overview).trim() || "正在生成…") : stripOverviewLabel(summary.overview);
    ov.appendChild(ovText); shell.appendChild(ov);
    const tree = document.createElement("div"); tree.className = "tree";
    for (let i = 0; i < sections.length; i += 1) tree.appendChild(this.createStreamSectionEl(sections[i], i));
    shell.appendChild(tree);
    if (this.isStreaming && (showLoadingFooter || !sections.length)) {
      const loading = document.createElement("div"); loading.className = "summary-tree-loading";
      setTrustedInnerHTML(loading, renderStreamingSparkle()); shell.appendChild(loading);
    }
    summaryEl.replaceChildren(shell);
    summaryEl.scrollTop = scrollTop; this.updateScrollFadeState(summaryEl);
    return true;
  }

  private ensureSummaryActionRailInPlace(): void {
    if (this.q(".floating-action-dock")) return;
    const panel = this.q(".panel");
    if (!panel) return;
    const dock = this.createElementFromHtml(this.renderActionRail(true, false, this.getActiveDockStatusText()));
    panel.appendChild(dock);
    const copyBtn = dock.querySelector<HTMLElement>("[data-action='copy-summary']"), dlBtn = dock.querySelector<HTMLElement>("[data-action='download-summary']");
    if (copyBtn) attachButtonWithInstantFeedback(copyBtn, () => void this.exportActiveContent("copy"));
    if (dlBtn) attachButtonWithInstantFeedback(dlBtn, () => void this.exportActiveContent("download"));
    bindIconTooltipGroup(dock, panel); this.syncToastBottomOffset();
  }

  private createStreamSectionEl(section: SummarySection, index: number): HTMLElement {
    const el = document.createElement("section");
    el.className = `tree-section section-${index % 4}`;
    el.setAttribute("data-stream-section", String(index));
    const node = document.createElement("div"); node.className = "node major";
    const titleWrap = document.createElement("div"); titleWrap.className = "tree-section-title";
    const h3 = document.createElement("h3"); h3.textContent = section.title;
    titleWrap.appendChild(h3);
    const ul = document.createElement("ul");
    const sid = String(index);
    for (let pi = 0; pi < section.points.length; pi += 1) ul.appendChild(this.createStreamPointEl(section.points[pi], 0, `${sid}.${pi}`));
    el.append(node, titleWrap, ul);
    this.caches.streamText.set(el, section.title); this.caches.secRefs.set(el, section); this.caches.childUl.set(el, ul);
    return el;
  }

  private createStreamPointEl(point: SummaryPoint, depth: number, streamPath: string): HTMLElement {
    const li = document.createElement("li");
    li.setAttribute("data-stream-point", streamPath);
    const dot = document.createElement("span"); dot.className = "node minor";
    li.appendChild(dot);
    if (depth >= 1) {
      const tl = this.resolveSummaryPointTimeline(point.text), src = tl?.sourceText ?? point.text;
      const wrap = document.createElement("span"); wrap.className = "summary-child-jump";
      const txt = document.createElement("span"); txt.className = "summary-child-jump-text"; txt.textContent = src;
      wrap.appendChild(txt);
      if (tl) { const ts = document.createElement("span"); ts.className = "summary-child-timestamp"; ts.textContent = `[${tl.label}]`; wrap.appendChild(ts); }
      const btn = document.createElement("button"); btn.className = "summary-child-jump-button"; btn.type = "button";
      btn.setAttribute("data-source-jump", src);
      if (tl) { btn.setAttribute("data-source-jump-start", String(tl.start)); btn.setAttribute("aria-label", `跳到 ${tl.label}`); }
      else btn.setAttribute("aria-label", "跳到来源");
      btn.appendChild(cloneNavIcon());
      wrap.appendChild(btn); li.appendChild(wrap);
    } else {
      const sp = document.createElement("span"); sp.textContent = point.text; li.appendChild(sp);
    }
    if (point.children?.length) {
      const ul = document.createElement("ul"); ul.className = "children";
      for (let ci = 0; ci < point.children.length; ci += 1) ul.appendChild(this.createStreamPointEl(point.children[ci], depth + 1, `${streamPath}.${ci}`));
      li.appendChild(ul); this.caches.childUl.set(li, ul);
    }
    this.caches.streamText.set(li, point.text); this.caches.ptRefs.set(li, point);
    return li;
  }

  private syncStreamingSections(tree: HTMLElement, sections: SummarySection[]): void {
    const count = sections.length;
    for (let i = 0; i < count; i += 1) {
      const section = sections[i], sid = String(i), direct = tree.children[i] as HTMLElement | undefined;
      let el = direct?.getAttribute("data-stream-section") === sid ? direct : findDirectStreamChild(tree, "data-stream-section", sid);
      if (!el) {
        el = this.createStreamSectionEl(section, i);
        el.setAttribute("data-stream-entering", "true"); clearMotionAttribute(el, "data-stream-entering", STREAM_NODE_ENTER_MS);
      } else {
        const cls = `tree-section section-${i % 4}`;
        if (el.className !== cls) el.className = cls;
        if (this.caches.secRefs.get(el) !== section) {
          if (this.caches.streamText.get(el) !== section.title) { const h3 = el.querySelector<HTMLElement>("h3"); if (h3) h3.textContent = section.title; this.caches.streamText.set(el, section.title); }
          const ul = this.getCachedUl(el); if (ul) this.syncStreamingPoints(ul, section.points, sid, 0);
          this.caches.secRefs.set(el, section);
        }
      }
      if (tree.children[i] !== el) tree.insertBefore(el, tree.children[i] ?? null);
    }
    trimStreamTail(tree, count, "data-stream-section");
  }

  private syncStreamingPoints(list: HTMLElement, points: SummaryPoint[], prefix: string, depth: number): void {
    const count = points.length;
    for (let i = 0; i < count; i += 1) {
      const point = points[i], pPath = `${prefix}.${i}`, direct = list.children[i] as HTMLElement | undefined;
      let el = direct?.getAttribute("data-stream-point") === pPath ? direct : findDirectStreamChild(list, "data-stream-point", pPath);
      if (!el) {
        el = this.createStreamPointEl(point, depth, pPath);
        el.setAttribute("data-stream-entering", "true"); clearMotionAttribute(el, "data-stream-entering", STREAM_NODE_ENTER_MS);
      } else if (this.caches.ptRefs.get(el) !== point) {
        if (this.caches.streamText.get(el) !== point.text) { this.updateStreamingPointText(el, point, depth); this.caches.streamText.set(el, point.text); }
        let childUl = this.getCachedUl(el);
        if (point.children?.length) {
          if (!childUl) { childUl = document.createElement("ul"); childUl.className = "children"; el.appendChild(childUl); this.caches.childUl.set(el, childUl); }
          this.syncStreamingPoints(childUl, point.children, pPath, depth + 1);
        } else if (childUl) { childUl.remove(); this.caches.childUl.delete(el); }
        this.caches.ptRefs.set(el, point);
      }
      if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null);
    }
    trimStreamTail(list, count, "data-stream-point");
  }

  private getCachedUl(parent: HTMLElement): HTMLElement | undefined {
    const cached = this.caches.childUl.get(parent);
    if (cached && cached.parentElement === parent) return cached;
    for (let i = 0; i < parent.children.length; i += 1) {
      const c = parent.children[i]; if (c instanceof HTMLElement && c.tagName === "UL") { this.caches.childUl.set(parent, c); return c; }
    }
    return undefined;
  }

  private updateStreamingPointText(pointEl: HTMLElement, point: SummaryPoint, depth: number): void {
    if (depth >= 1) {
      const wrap = pointEl.querySelector<HTMLElement>(":scope > .summary-child-jump");
      const jumpText = wrap?.querySelector<HTMLElement>(".summary-child-jump-text"), jumpBtn = wrap?.querySelector<HTMLElement>(".summary-child-jump-button");
      const tl = this.resolveSummaryPointTimeline(point.text), src = tl?.sourceText ?? point.text;
      if (jumpText) jumpText.textContent = src;
      let ts = wrap?.querySelector<HTMLElement>(".summary-child-timestamp");
      if (tl) { if (!ts) { ts = document.createElement("span"); ts.className = "summary-child-timestamp"; jumpBtn?.before(ts); } ts.textContent = `[${tl.label}]`; }
      else ts?.remove();
      if (jumpBtn) {
        jumpBtn.dataset.sourceJump = src;
        if (tl) { jumpBtn.dataset.sourceJumpStart = String(tl.start); jumpBtn.setAttribute("aria-label", `跳到 ${tl.label}`); }
        else { delete jumpBtn.dataset.sourceJumpStart; jumpBtn.setAttribute("aria-label", "跳到来源"); }
      }
      return;
    }
    for (let i = 0; i < pointEl.children.length; i += 1) {
      const c = pointEl.children[i]; if (c instanceof HTMLElement && c.tagName === "SPAN" && !c.classList.contains("node")) { c.textContent = point.text; return; }
    }
  }

  private createElementFromHtml(html: string): HTMLElement {
    if (!sharedTemplate || sharedTemplate.ownerDocument !== document) sharedTemplate = document.createElement("template");
    setTrustedInnerHTML(sharedTemplate, html.trim());
    return sharedTemplate.content.firstElementChild as HTMLElement;
  }

  async mount(): Promise<boolean> {
    if (this.st.mounted) return false;
    this.st.mounted = true;
    Object.assign(this.element.style, { position: "fixed", zIndex: "2147483647", top: "18px", right: "18px" });
    this.element.style.setProperty("visibility", "visible", "important");
    return true;
  }

  async open(autoSummarize?: boolean, options: PanelOpenOptions = {}): Promise<void> {
    const trace = this.caches.genPromise ? undefined : this.fullChain.start();
    try { await this.fullChain.timeStage("mount", () => this.mount()); }
    catch (error) { this.fullChain.finish("error", false, { stage: "mount", error }); throw error; }

    this.clearTimer("panelClose");
    const existingPanel = this.q(".panel");
    if (existingPanel) stopPanelAnimation(existingPanel);
    const openSessionId = ++this.st.closeSessionId, wasConnected = this.element.isConnected;
    this.element.removeAttribute("data-closing");
    this.st.panelClosed = false;
    const shouldAnimateOpen = options.animate !== false && this.element.getAttribute("data-open") !== "true" && !prefersReducedMotion();
    if (!this.geometry.userResizedPanelHeight) this.element.style.height = "calc(100vh - 40px)";
    this.element.style.setProperty("visibility", "visible", "important");
    this.element.setAttribute("data-open", "true");
    this.panelView = "content"; this.activeView = "summary"; this.resetSourceDerivedState();
    if (this.caches.genPromise) { this.render(); this.syncLiquidControls(); if (this.st.summaryRefreshing) this.syncSummaryRefreshingUi(); this.applyOpenPresentation(shouldAnimateOpen, options); return; }

    try { await this.loadPanelBootstrapWithTrace(); }
    catch (error) { this.fullChain.finish("error", false, { stage: this.fullChain.stageFailed("settings") ? "settings" : "cache", error }); throw error; }

    // INV-SM-06: Abort if closed or detached while awaiting bootstrap.
    if (this.st.closeSessionId !== openSessionId || this.element.getAttribute("data-open") !== "true" || this.element.getAttribute("data-closing") === "true" || (wasConnected && !this.element.isConnected)) {
      if (trace) this.fullChain.clear(trace);
      this.liquidGlass?.dispose();
      return;
    }

    const shouldAuto = autoSummarize ?? (this.settings?.autoSummarize ?? true);
    if (this.cache?.summary) {
      this.status = "ready"; this.fullChain.setSourceKind(this.cache.source.sourceKind); this.fullChain.finish("cache-hit", true);
      this.render(); this.syncLiquidControls(); this.applyOpenPresentation(shouldAnimateOpen, options);
      if (shouldAuto && shouldRevalidateBilibiliFallbackCache(this.cache)) void this.revalidateBilibiliFallbackCache();
      return;
    }
    if (shouldAuto) { void this.generateSummary({ yieldBeforeExtract: true }); this.syncLiquidControls(); this.applyOpenPresentation(shouldAnimateOpen, options); return; }
    if (trace) this.fullChain.clear(trace);
    this.render(); this.syncLiquidControls(); this.applyOpenPresentation(shouldAnimateOpen, options);
  }

  private applyOpenPresentation(shouldAnimateOpen: boolean, options: PanelOpenOptions): void {
    const panel = this.q(".panel");
    if (!panel) return;
    if (shouldAnimateOpen || options.animate !== false) animatePanelOpen(panel, !shouldAnimateOpen);
    else { panel.style.opacity = "1"; panel.style.transform = "none"; }
  }

  isOpen(): boolean { return this.element.isConnected && this.element.getAttribute("data-open") === "true" && this.element.getAttribute("data-closing") !== "true"; }
  toggle(autoSummarize?: boolean): Promise<void> { return this.isOpen() ? (this.close(), Promise.resolve()) : this.open(autoSummarize, { animate: false }); }

  private syncLiquidControls(): void {
    if (!this.isOpen()) { this.liquidGlass?.dispose(); return; }
    const hasTargetControls = this.panelView === "settings" || Boolean(this.q('.thinking-toggle[data-action="thinking-toggle"]'));
    if (!hasTargetControls) {
      if (this.liquidGlass?.isMounted()) this.liquidGlass.syncControls();
      return;
    }
    const bridge = (this.liquidGlass ??= new LiquidGlassBridge(this.root, this.element));
    void bridge.sync({
      theme: this.settings ? resolveTheme(this.settings) : (this.element.getAttribute("data-theme") === "light" ? "light" : "dark"),
      isOpen: true,
      hasTargetControls: true
    });
  }

  close(): void {
    this.st.panelClosed = true;
    this.kubaiMotion?.stopAll();
    this.liquidGlass?.dispose();
    this.cancelDockMorphAnimations(); this.cancelDockScrollAnimation();
    this.clearTimer("panelClose", "topAction", "sourceRefresh", "sourceTextEnter", "sourceTextExit", "dockHide");
    this.st.sourceTextViewEntering = false; this.st.topAction = undefined; this.deepseekProbeGate.reset();
    const refreshBtn = this.q<HTMLButtonElement>("[data-action='refresh']");
    refreshBtn?.classList.remove("spinning", "is-busy");
    refreshBtn?.removeAttribute("aria-busy");
    this.q(".summary")?.classList.remove("is-refreshing");
    this.st.overlayEpoch += 1; this.st.sourceRefresh = undefined; this.st.sourceRefreshSessionId += 1;
    this.syncSourceRefreshButton();
    this.syncFloatingDockStatus(null);
    detachAllFloatingMenuListeners(this.root); this.providerModelMenu.invalidatePendingRequests();
    this.closeCascadeSubmenu(true); this.closeClearAllPopconfirm({ immediate: true, restoreFocus: false }); this.closeDiagnosticModal({ immediate: true, restoreFocus: false });

    const sessionId = ++this.st.closeSessionId;
    this.element.removeAttribute("data-opening");
    this.trackedVideo?.removeEventListener("timeupdate", this.handleVideoTimeUpdate); this.trackedVideo = undefined;
    const panel = this.q(".panel");
    if (this.element.getAttribute("data-open") !== "true" || !panel) {
      this.element.removeAttribute("data-open"); this.element.removeAttribute("data-closing");
      if (panel) stopPanelAnimation(panel);
      return;
    }
    this.element.setAttribute("data-closing", "true");
    animatePanelClose(panel, () => {
      if (sessionId !== this.st.closeSessionId) return;
      this.element.removeAttribute("data-open"); this.element.removeAttribute("data-closing");
    }, prefersReducedMotion());
  }

  private async loadPanelBootstrapWithTrace(): Promise<void> {
    const t0 = Date.now();
    try {
      const res = await getPanelBootstrap(location.href, location.hostname);
      if (isPanelBootstrapResponse(res)) {
        this.settings = res.settings; this.providers = res.providers;
        this.applyRestoredPanelState(res.panelState, false); await this.applyLoadedCache(res.cache);
        const ms = elapsedMs(t0);
        this.fullChain.recordStage("settings", { ok: true, durationMs: ms });
        this.fullChain.recordStage("cache", { ok: true, durationMs: ms, hit: Boolean(this.cache?.summary) });
        return;
      }
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("YM_GET_PANEL_BOOTSTRAP"))) { this.fullChain.recordStage("settings", { ok: false, durationMs: elapsedMs(t0) }); throw error; }
    }
    await this.fullChain.timeStage("settings", async () => {
      const [settings, providers] = await Promise.all([getSettings(), getProviders(), this.restorePanelState()]);
      this.settings = settings; this.providers = providers;
    });
    await this.fullChain.timeStage("cache", async () => { await this.applyLoadedCache((await getPageCache(location.href)).cache); }, () => ({ hit: Boolean(this.cache?.summary) }));
  }

  private async restorePanelState(): Promise<void> { this.applyRestoredPanelState((await getPanelState(location.hostname)).state, true); }

  private applyRestoredPanelState(state: PanelState | undefined, useMeasured = false): void {
    if (!state || typeof state.left !== "number" || typeof state.top !== "number") return;
    const w = (useMeasured ? this.element.offsetWidth : parseFloat(this.element.style.width)) || 400;
    const h = (useMeasured ? this.element.offsetHeight : parseFloat(this.element.style.height)) || 600;
    const hb = resolveDragBounds(window.innerWidth, w), vb = resolveDragBounds(window.innerHeight, h);
    this.element.style.left = `${clamp(state.left, hb.min, hb.max)}px`; this.element.style.top = `${clamp(state.top, vb.min, vb.max)}px`; this.element.style.right = "auto";
  }

  private async refreshCommandShortcutsInSettings(): Promise<void> {
    if (this.panelView !== "settings") return;
    try { const res = await getCommandShortcuts(); this.commandShortcuts = res.shortcuts && typeof res.shortcuts === "object" ? res.shortcuts : {}; } catch { this.commandShortcuts = {}; }
    if (this.panelView !== "settings") return;
    const input = this.q<HTMLInputElement>(`[data-panel-command-shortcut='${SUMMARY_SHORTCUT_COMMAND}']`);
    if (input) input.value = this.commandShortcuts[SUMMARY_SHORTCUT_COMMAND] || "未设置"; else this.renderSettingsInPlace();
  }

  private async applyLoadedCache(incoming: PageCache | undefined): Promise<void> {
    const raw = incoming?.source.sourceKind === "bilibili-official-summary" ? undefined : incoming;
    const stored = raw?.summary ? { ...raw, summary: mergeSummaryWithMeaningfulFallback(raw.summary) } : raw;
    const stale = Boolean(stored?.summary && !hasMeaningfulSummary(stored.summary));
    if (stale) await clearPageCache(location.href);
    const cache = stale && stored ? { source: stored.source } : stored;
    if (cache?.source.url !== this.cache?.source.url) this.resetSourceDerivedState();
    this.cache = cache;
  }

  private runExclusiveSummary(task: () => Promise<void>): Promise<void> {
    if (this.caches.genPromise) return this.caches.genPromise;
    const p = task().finally(() => { if (this.caches.genPromise === p) this.caches.genPromise = undefined; });
    this.caches.genPromise = p;
    return p;
  }

  private revalidateBilibiliFallbackCache(): Promise<void> {
    return this.runExclusiveSummary(async () => {
      const prev = this.cache; if (!prev?.summary) return;
      const trace = this.fullChain.ensure();
      let source: SourcePayload;
      try { source = await this.extractCurrentSourceWithTrace(); }
      catch (error) { this.fullChain.finish("error", false, { stage: "extraction", error }); this.render(); console.warn("[YouMind] bilibili fallback cache revalidation failed", error instanceof Error ? error.message : String(error)); return; }
      if (source.sourceKind !== "bilibili-transcript") {
        if (source.sourceKind === "fallback") { this.cache = { ...prev, source: { ...prev.source, warning: source.warning, extractionDiagnostics: source.extractionDiagnostics } }; this.status = "ready"; }
        this.fullChain.clear(trace); this.render(); return;
      }
      try { await this.generateSummaryForSource(source); }
      catch (error) {
        this.resetSummaryStreamState(); this.cache = prev; this.status = "ready"; this.error = "";
        this.fullChain.finish("error", false, { stage: "summary", error });
        if (!this.isSourceTextVisible()) this.render();
        console.warn("[YouMind] bilibili transcript cache upgrade failed", error instanceof Error ? error.message : String(error));
      }
    });
  }

  private async extractCurrentSourceWithTrace(): Promise<SourcePayload> {
    this.fullChain.ensure(); const t0 = Date.now();
    try {
      const source = await extractCurrentSource();
      this.fullChain.setSourceKind(source.sourceKind);
      this.fullChain.recordStage("extraction", { ok: true, durationMs: elapsedMs(t0), route: fullChainSourceRoute(source) });
      return source;
    } catch (error) { this.fullChain.recordStage("extraction", { ok: false, durationMs: elapsedMs(t0), route: "unknown" }); throw error; }
  }

  private generateSummary(options: { yieldBeforeExtract?: boolean } = {}): Promise<void> {
    return this.runExclusiveSummary(async () => {
      const sid = this.st.streamSessionId;
      try {
        this.status = "extracting"; this.error = ""; this.panelView = "content"; this.activeView = "summary";
        this.resetSourceDerivedState(); this.cache = undefined; this.render();
        if (options.yieldBeforeExtract) {
          await new Promise<void>((r) => typeof requestAnimationFrame === "function" && document.visibilityState !== "hidden" ? requestAnimationFrame(() => window.setTimeout(r, 0)) : window.setTimeout(r, 0));
          if (sid !== this.st.streamSessionId) return;
        }
        const source = await this.extractCurrentSourceWithTrace();
        if (sid !== this.st.streamSessionId) return;
        await this.generateSummaryForSource(source);
      } catch (error) {
        if (sid !== this.st.streamSessionId) return;
        this.resetSummaryStreamState(); this.status = "error"; this.error = error instanceof Error ? error.message : String(error);
        this.fullChain.finish("error", false, { stage: this.fullChain.resolveErrorStage(), error });
        if (!this.isSourceTextVisible()) this.render();
      }
    });
  }

  private async generateSummaryForSource(source: SourcePayload, options: GenerateSummaryForSourceOptions = {}): Promise<void> {
    const sid = this.st.streamSessionId, preserve = Boolean(options.preserveExistingSummary && this.cache?.summary);
    const wasPendingLoading = !preserve && this.status === "extracting" && this.canRenderSummaryPreview() && !isTranscriptSource(source.sourceKind) && !source.warning && Boolean(this.q(".summary.summary-stream-pending"));
    this.resetSourceDerivedState({ preserveSourceTextView: preserve });
    this.cache = preserve && this.cache ? { ...this.cache, source } : { source };
    this.status = "generating";
    this.summaryStream.reset(); this.summaryRequestId = createPanelRequestId("summary"); this.isStreaming = true;
    if (preserve) {
      this.startSummaryRefreshing();
    } else {
      this.clearSummaryRefreshing();
      const pageRow = wasPendingLoading ? this.q(".page-row") : null;
      if (pageRow && this.panelView === "content" && !this.sourceTextViewOpen) pageRow.replaceWith(this.createElementFromHtml(this.renderPageTitleRow(source)));
      else this.render();
    }

    const trace = this.fullChain.ensure(); trace.sourceKind = source.sourceKind;
    if (!trace.stages.extraction) this.fullChain.recordStage("extraction", { ok: true, durationMs: 0, route: fullChainSourceRoute(source) });
    const t0 = Date.now();
    let nextCache: PageCache;
    try {
      const res = await generateSummary(source, this.summaryRequestId, trace.traceId, options.cachePolicy);
      if (sid !== this.st.streamSessionId) return;
      const rawCache: PageCache = !res.cache ? { source, summary: res.summary, summaryMeta: res.meta }
        : res.cache.source?.sourceMarkdown === undefined && source.sourceMarkdown !== undefined && res.cache.source?.text === source.text
          ? { ...res.cache, source: { ...res.cache.source, sourceMarkdown: source.sourceMarkdown } } : res.cache;
      if (rawCache.summary) {
        const merged = this.summaryStream.mergeFinal(rawCache.summary);
        if (!hasMeaningfulSummary(merged)) throw new Error("模型返回的摘要 JSON 无法解析：模型仅返回占位摘要");
        nextCache = { ...rawCache, summary: merged };
      } else nextCache = rawCache;
      const tm = res.meta?.timing;
      this.fullChain.recordStage("summary", {
        ok: true, durationMs: elapsedMs(t0),
        ...(tm?.providerFirstChunkMs !== undefined ? { providerFirstChunkMs: tm.providerFirstChunkMs } : {}),
        ...(tm?.providerDurationMs !== undefined ? { providerDurationMs: tm.providerDurationMs } : {}),
        ...(tm?.parseDurationMs !== undefined ? { parseDurationMs: tm.parseDurationMs } : {})
      });
    } catch (error) { this.fullChain.recordStage("summary", { ok: false, durationMs: elapsedMs(t0) }); throw error; }

    this.resetSummaryStreamState(); this.cache = nextCache; this.status = "ready";
    const rt0 = Date.now();
    const inPlace = Boolean(
      nextCache.summary && this.canRenderSummaryPreview() &&
      ((this.updateVisibleSummaryContent(nextCache.summary) && (this.q(".summary-tree-loading")?.remove(), true)) || this.replaceVisibleSummaryInPlace(nextCache.summary))
    );
    if (inPlace) this.ensureSummaryActionRailInPlace();
    this.fullChain.recordStage("render", { ok: true, durationMs: elapsedMs(rt0) }); this.fullChain.finish("generated", true);
    if (inPlace) { this.updateSourceChromeInPlace(); return; }
    if ((this.panelView === "content" && this.activeView !== "summary") || this.isSourceTextVisible()) return;
    this.render();
  }

  private regenerateSummaryWithoutClearing(): Promise<void> {
    return this.runExclusiveSummary(async () => {
      const sid = this.st.streamSessionId;
      const summaryScrollTop = this.canRenderSummaryPreview() ? (this.q(".summary")?.scrollTop ?? this.lastSummaryScrollTop) : this.lastSummaryScrollTop;
      const chromeHidden = this.st.summaryChromeHidden, prevCache = this.cache;
      this.sourceTextViewOpen = false;
      try {
        this.error = ""; this.panelView = "content"; this.activeView = "summary";
        this.resetSourceDerivedState(); this.resetSummaryStreamState();
        const ps = prevCache?.source;
        const reusable = ps && ps.text.trim() && ps.sourceKind !== "fallback" && !ps.extractionDiagnostics?.lowConfidence && normalizeCacheUrl(ps.url) === normalizeCacheUrl(location.href) ? ps : undefined;
        const preserveExistingSummary = Boolean(prevCache?.summary);
        this.status = "extracting";
        if (preserveExistingSummary) {
          if (this.q(".content-view-summary > .summary")) this.startSummaryRefreshing();
          else { this.st.summaryRefreshing = true; this.renderContentPreservingScroll(summaryScrollTop); }
        } else {
          this.renderContentPreservingScroll(summaryScrollTop);
        }
        const source = reusable ?? await this.extractCurrentSourceWithTrace();
        if (sid !== this.st.streamSessionId) return;
        await this.generateSummaryForSource(source, { preserveExistingSummary });
        const scroller = this.q(".summary");
        const keepChromeHidden = Boolean(chromeHidden && scroller && scroller.scrollTop > 0 && (scroller.scrollHeight === 0 || scroller.scrollHeight - scroller.clientHeight > CHROME_COLLAPSE_HEIGHT));
        this.setSummaryChromeHidden(keepChromeHidden);
      } catch (error) {
        if (sid !== this.st.streamSessionId) return;
        this.resetSummaryStreamState(); this.fullChain.finish("error", false, { stage: this.fullChain.resolveErrorStage(), error });
        if (prevCache?.summary) { this.cache = prevCache; this.status = "ready"; this.error = ""; }
        else { this.status = "error"; this.error = error instanceof Error ? error.message : String(error); }
        if (!this.isSourceTextVisible()) this.renderContentPreservingScroll(summaryScrollTop);
      }
    });
  }

  private refreshSource(): Promise<void> {
    const existing = this.caches.work.get("refresh-source");
    if (existing) return existing;
    if (this.st.sourceRefresh === "loading") return Promise.resolve();
    const prevWork = this.caches.genPromise;
    const sid = this.st.sourceRefreshSessionId;
    const streamSid = this.st.streamSessionId;
    this.clearTimer("sourceRefresh");
    this.st.sourceRefresh = "loading";
    this.syncSourceRefreshButton();
    const job = (async () => {
      if (prevWork) { try { await prevWork; } catch { /* ignore */ } }
      if (sid !== this.st.sourceRefreshSessionId) return;
      const scrollTop = this.q(".summary, .subtitle-view, .source-text-view")?.scrollTop ?? 0;
      try {
        const prevCache = this.cache, prev = prevCache?.source, source = await extractCurrentSource({ stabilize: true });
        if (sid !== this.st.sourceRefreshSessionId) return;
        if (prev?.sourceKind !== source.sourceKind || JSON.stringify(prev?.segments ?? []) !== JSON.stringify(source.segments ?? []) || (prev?.sourceMarkdown ?? prev?.text ?? "").trim() !== (source.sourceMarkdown ?? source.text ?? "").trim()) this.resetSourceDerivedState();
        if (prevCache?.summary && prev && !isSameSummarySource(prev, source)) {
          this.resetSourceDerivedState();
          try {
            await this.generateSummaryForSource(source);
          } catch (error) {
            if (streamSid === this.st.streamSessionId) {
              this.resetSummaryStreamState();
              this.status = "error";
              this.error = error instanceof Error ? error.message : String(error);
              this.fullChain.finish("error", false, { stage: this.fullChain.resolveErrorStage(), error });
              if (sid === this.st.sourceRefreshSessionId) this.st.sourceRefresh = "failure";
              if (!this.isSourceTextVisible()) this.render();
              else this.syncSourceRefreshButton();
            }
            return;
          }
          if (sid !== this.st.sourceRefreshSessionId) return;
          this.st.sourceRefresh = "success"; this.syncSourceRefreshButton(); return;
        }
        this.cache = { ...(prevCache ?? {}), source }; this.status = this.cache.summary ? "ready" : this.status; this.st.sourceRefresh = "success";
        if (!this.updateSourceChromeInPlace()) this.renderContentPreservingScroll(scrollTop);
        this.syncSourceRefreshButton();
      } catch { if (sid === this.st.sourceRefreshSessionId) { this.st.sourceRefresh = "failure"; this.syncSourceRefreshButton(); } }
      finally {
        if (sid === this.st.sourceRefreshSessionId) {
          this.setTimer("sourceRefresh", 900, () => {
            if (sid !== this.st.sourceRefreshSessionId) return;
            this.st.sourceRefresh = undefined;
            this.syncSourceRefreshButton();
          });
        }
      }
    })();
    this.caches.work.set("refresh-source", job); this.caches.genPromise = job;
    return job.finally(() => { if (this.caches.work.get("refresh-source") === job) this.caches.work.delete("refresh-source"); if (this.caches.genPromise === job) this.caches.genPromise = undefined; });
  }

  private updateSourceChromeInPlace(): boolean {
    const source = this.cache?.source;
    if (!source || this.panelView !== "content" || !this.q(".panel")) return false;
    const isSourceView = this.isSourceTextVisible() && Boolean(this.q(".source-text-view"));
    const summary = this.q(".summary");
    if (!isSourceView && (!summary || summary.classList.contains("subtitle-view"))) return false;
    const titleEl = this.q(".page-title-text"), metaRow = this.q(".page-meta-row");
    if (titleEl) titleEl.textContent = source.title || document.title || "当前页面";
    if (metaRow) setTrustedInnerHTML(metaRow, renderPageMetaRow(source.authorName));
    if (isSourceView) {
      const countEl = this.q(".source-text-count");
      if (countEl) countEl.textContent = formatCharacterCount(source.text.length);
    }
    return true;
  }

  private syncSourceRefreshButton(): void {
    const btn = this.q<HTMLButtonElement>("[data-action='refresh-source']");
    const state = this.st.sourceRefresh;
    if (btn) {
      btn.className = `dock-action${state ? ` source-refresh-${state}` : ""}`;
      const loading = state === "loading";
      btn.disabled = loading;
      if (loading) btn.setAttribute("aria-busy", "true");
      else btn.removeAttribute("aria-busy");
      setTrustedInnerHTML(btn, renderStatusIcon(state));
    }
    this.syncFloatingDockStatus();
  }

  private syncProbeButton(): void {
    const btn = this.q<HTMLButtonElement>("[data-action='refresh-deepseek-web']");
    if (!btn) return;
    btn.classList.remove("loading", "success", "failure");
    if (this.st.probeFeedback) btn.classList.add(this.st.probeFeedback);
    setTrustedInnerHTML(btn, renderStatusIcon(this.st.probeFeedback));
  }

  private render(): void {
    this.element.setAttribute("data-theme", this.settings ? resolveTheme(this.settings) : "dark");
    this.element.toggleAttribute("data-collapsed", false);
    this.sub.items = undefined; this.sub.activeEl = undefined;

    const panelContent = this.panelView === "settings"
      ? `${this.renderSettingsPanel()}${this.providerModelMenu.renderCandidates()}`
      : `<header class="topbar" data-drag-handle><div class="brand">${this.renderModelSelect()}</div><div class="thinking-slot">${this.renderThinkingLevelSelect()}</div><div class="top-actions"><button class="icon-button" data-action="settings" aria-label="设置">${renderKubaiIcon("settings")}</button><button class="icon-button${this.st.topAction === "refresh" ? " spinning" : ""}${this.st.summaryRefreshing ? " is-busy" : ""}" data-action="refresh" aria-label="重新生成摘要"${this.st.summaryRefreshing ? ' aria-busy="true"' : ""}>${renderKubaiIcon("rotate-cw")}</button><button class="icon-button" data-action="close" aria-label="关闭">${renderKubaiIcon("x")}</button></div></header>${this.renderBody(this.cache?.summary)}`;
    const panelHtml = `<section class="panel${this.diag.open ? " has-modal" : ""}" role="dialog" aria-label="摘意面板">${panelContent}</section>${this.diag.open ? this.renderDiagnosticModal() : ""}`;
    const existingStyle = this.root.querySelector("style");
    const candidateFocus = this.panelView === "settings" ? this.providerModelMenu.captureCandidateFocus() : undefined;

    if (existingStyle) {
      const existingPanel = this.q(".panel");
      if (existingPanel) {
        detachAllFloatingMenuListeners(this.root); this.providerModelMenu.detachListeners(); this.detachPopconfirmListeners(); this.closeCascadeSubmenu(true);
        existingPanel.classList.toggle("has-modal", this.diag.open); existingPanel.inert = this.diag.open;
        if (this.diag.open) existingPanel.setAttribute("aria-hidden", "true"); else existingPanel.removeAttribute("aria-hidden");
        this.kubaiMotion?.stopAll();
        this.cancelDockMorphAnimations(); this.cancelDockScrollAnimation();
        setTrustedInnerHTML(existingPanel, panelContent);
        const overlay = this.q(".diagnostic-overlay");
        if (this.diag.open && this.diag.text) {
          if (!overlay || overlay.classList.contains("closing")) { overlay?.remove(); existingPanel.after(this.createElementFromHtml(this.renderDiagnosticModal())); }
        } else if (overlay && !overlay.classList.contains("closing")) overlay.remove();
      } else (this.root.querySelector("style[data-ym-liquid-glass-style]") ?? existingStyle).after(this.createElementFromHtml(panelHtml));
    } else {
      setTrustedInnerHTML(this.root, `<style>${panelCss}</style>${panelHtml}`);
      if (this.st.mounted && !this.st.toasterMounted) { mountToaster(this.root); this.st.toasterMounted = true; }
    }

    applyNoTranslate(this.element);
    for (let i = 0; i < this.root.children.length; i += 1) { const c = this.root.children[i]; if (c.tagName !== "STYLE" && c.tagName !== "LINK") applyNoTranslate(c as HTMLElement); }
    this.bindEmptyCoverFallback(); this.bindEvents(); this.st.settingsEntering = false;
    if (this.panelView === "content") {
      const scroller = this.q(".summary, .subtitle-view, .source-text-view");
      if (scroller) scroller.scrollTop = 0;
      if (this.sourceTextViewOpen) this.lastSourceTextScrollTop = 0;
      else this.lastSummaryScrollTop = 0;
      this.setSummaryChromeHidden(false);
      this.clearTimer("dockHide");
      this.q(".panel")?.classList.remove("dock-hidden");
      if (scroller) {
        this.updateScrollFadeState(scroller);
        if (scroller.classList.contains("source-text-view")) {
          this.q(".source-text-view-header")?.classList.toggle("scrolled", scroller.scrollTop > 1);
        }
      }
      this.syncTabsIndicator(this.st.contentViewEntering);
    } else {
      const sp = this.q(".panel-settings"); if (sp) { syncSegmentedControlIndicator(sp); this.syncSettingsHeadScroll(sp); }
      this.providerModelMenu.syncRenderedCandidates(candidateFocus);
    }
    this.syncToastBottomOffset();
    this.syncLiquidControls();
    if (this.st.contentViewEntering) {
      const view = this.q(".content-view.entering");
      const clear = () => { this.st.contentViewEntering = false; this.st.tabNavDir = undefined; view?.classList.remove("entering", "entering-from-right", "entering-from-left"); view?.removeAttribute("data-nav-dir"); };
      if (view) requestAnimationFrame(() => requestAnimationFrame(clear)); else clear();
    }
  }

  private renderSettingsInPlace(scrollTop = this.q(".panel-settings")?.scrollTop ?? 0): void {
    if (this.st.settingsExiting) return;
    this.render();
    const el = this.panelView === "settings" ? this.q(".panel-settings") : null;
    if (el) el.scrollTop = scrollTop;
    this.syncLiquidControls();
  }

  private renderContentPreservingScroll(scrollTop = this.q(".summary, .subtitle-view, .source-text-view")?.scrollTop ?? 0): void {
    const chromeHidden = this.st.summaryChromeHidden;
    this.render();
    if (this.panelView !== "content") return;
    const scroller = this.q(".summary, .subtitle-view, .source-text-view");
    if (!scroller) return;
    const canHideChrome = Boolean(chromeHidden && scrollTop > 0 && (scroller.scrollHeight === 0 || scroller.scrollHeight - scroller.clientHeight > CHROME_COLLAPSE_HEIGHT));
    this.setSummaryChromeHidden(canHideChrome);
    scroller.scrollTop = scrollTop;
    if (scroller.classList.contains("subtitle-view")) { this.lastSubtitleScrollTop = scrollTop; this.sub.lastManualScrollAt = Date.now(); }
    else if (scroller.classList.contains("source-text-view")) {
      this.lastSourceTextScrollTop = scrollTop;
      this.q(".source-text-view-header")?.classList.toggle("scrolled", scrollTop > 1);
    }
    else this.lastSummaryScrollTop = scrollTop;
    this.updateScrollFadeState(scroller);
  }

  private renderPageTitleRow(source: SourcePayload | undefined): string {
    const title = source?.title || document.title || "当前页面", visual = source ? (source.authorAvatar || source.favicon) : undefined;
    const action = !source ? "" : this.sourceTextViewOpen ? "close-source-text-view" : "show-source-text", label = this.sourceTextViewOpen ? "返回摘要" : "查看正文";
    const titleHtml = action ? `<button class="page-title-text" data-action="${action}" type="button" aria-label="${label}">${escapeHtml(title)}</button>` : `<span class="page-title-text">${escapeHtml(title)}</span>`;
    return `<div class="page-row${this.sourceTextViewOpen ? " is-source-open" : ""}${action ? " is-clickable" : ""}"${action ? ` data-action="${action}"` : ""}><div class="page-title">${visual ? `<img src="${escapeAttribute(visual)}" alt="" />` : `<span class="leaf" aria-hidden="true">${renderKubaiIcon("globe", { size: 15, motion: false })}</span>`}<span class="page-title-copy">${titleHtml}${renderPageMetaRow(source?.authorName)}</span></div>${action ? `<button class="page-source-hint" data-action="${action}" type="button">${label}</button>` : ""}</div>`;
  }

  private renderBody(summary: PageCache["summary"]): string {
    const cache = this.cache, pageRow = this.renderPageTitleRow(cache?.source);
    if (this.sourceTextViewOpen && cache?.source) {
      const mdRaw = (cache.source.sourceMarkdown ?? cache.source.text ?? "").trim();
      const sourceStatusText = this.st.sourceRefresh === "loading" ? this.getSourceRefreshStatusText() : undefined;
      return `<main class="panel-body">${pageRow}<div class="source-text-view-wrapper${this.st.sourceTextViewEntering ? " entering" : ""}"><div class="source-text-view-header"><h2>正文 <span class="source-text-count">${formatCharacterCount(cache.source.text.length)}</span></h2></div><div class="source-text-view"><div class="md-body">${renderMarkdownCached(mdRaw)}</div></div></div></main>${this.renderSourceTextActionRail(cache.source, sourceStatusText)}`;
    }
    const preserve = Boolean(this.st.summaryRefreshing && summary), showLoading = !preserve && (this.status === "extracting" || this.status === "generating");
    const showSubTab = Boolean(cache?.source && isTranscriptSource(cache.source.sourceKind)), view: ContentView = showSubTab && this.activeView === "subtitle" ? "subtitle" : "summary";
    const showSumAct = view === "summary" && Boolean(summary && (!this.isStreaming || preserve)), showSubAct = Boolean(view === "subtitle" && cache?.source.segments?.length);
    const dirCls = this.st.contentViewEntering && this.st.tabNavDir ? (this.st.tabNavDir === "forward" ? " entering-from-right" : " entering-from-left") : "";
    const viewCls = `content-view content-view-${view}${this.st.contentViewEntering ? " entering" : ""}${dirCls}`;
    const navAttr = this.st.contentViewEntering && this.st.tabNavDir ? ` data-nav-dir="${this.st.tabNavDir}"` : "";
    const configured = Boolean(this.settings?.defaultProvider) && (this.settings?.defaultProvider === DEEPSEEK_WEB_PROVIDER_ID || Boolean(this.providers?.[this.settings?.defaultProvider ?? ""]));
    const hasErr = this.status === "error" && view === "summary" && configured;
    const summaryStatusText = view === "summary" && preserve && !hasErr && Boolean(summary) ? this.getSummaryRefreshStatusText() : undefined;
    const inner = view === "subtitle"
      ? this.subtitleTransform.renderView(this.findActiveSubtitleIndex(document.querySelector("video")?.currentTime ?? -1), cache?.source.text)
      : hasErr && !summary ? this.renderError() : showLoading ? this.renderStreamPreview() : summary ? this.renderSummary(summary.overview, summary.sections) : configured ? this.renderEmpty()
      : `<div class="setup-card"><div class="setup-badge" aria-hidden="true">${renderKubaiIcon("sparkles", { motion: false })}</div><h2 class="setup-title">先选一个模型服务</h2><p class="setup-desc">摘要会把这一页的内容交给模型处理，模型服务决定用哪个模型。</p><div class="setup-actions"><button class="setup-action setup-action-primary" data-action="setup-deepseek-web" type="button"><span class="setup-action-label">用 DeepSeek</span><span class="setup-action-meta">浏览器已登录 DeepSeek 就能直接用，不用另外填密钥</span></button><button class="setup-action" data-action="setup-custom-provider" type="button"><span class="setup-action-label">用其它服务商</span><span class="setup-action-meta">需要填服务地址和 API Key</span></button></div></div>`;
    return `${pageRow}${cache?.source.warning ? `<div class="warning-slot open" data-collapsible="true"><div class="warning-line">${escapeHtml(cache.source.warning)}</div></div>` : ""}<nav class="tabs" aria-label="内容视图"><button class="tab ${view === "summary" ? "active" : ""}" data-action="view-summary" type="button">${renderSummaryStarIcon()}摘要</button>${showSubTab ? `<button class="tab ${view === "subtitle" ? "active" : ""}" data-action="view-subtitle" type="button">${renderKubaiIcon("subtitles")}字幕</button><span class="tabs-indicator" aria-hidden="true"></span>` : ""}</nav>${hasErr && summary ? this.renderError() : ""}<div class="${viewCls}"${navAttr}>${inner}</div>${showSumAct || showSubAct ? this.renderActionRail(showSumAct, showSubAct, summaryStatusText) : ""}`;
  }

  private resolveWebProviderConfig(providerId: ProviderId): ProviderSettings[ProviderId] | undefined {
    return providerId === DEEPSEEK_WEB_PROVIDER_ID ? createDeepSeekWebProviderConfig(this.providers?.[DEEPSEEK_WEB_PROVIDER_ID]?.selectedModel ?? DEEPSEEK_WEB_MODELS[0]?.id ?? "", this.settings?.deepseekWebModels) : undefined;
  }

  private resolveHeaderModelContext() {
    if (!this.settings || !this.providers) return undefined;
    const providers = sanitizePanelProviders(this.providers), def = this.settings.defaultProvider ?? "";
    const currentProvider: ProviderId = providers[def] ? def : def === DEEPSEEK_WEB_PROVIDER_ID ? DEEPSEEK_WEB_PROVIDER_ID : "";
    const currentConfig = this.resolveWebProviderConfig(currentProvider) ?? providers[currentProvider];
    const currentModels = currentConfig ? panelVisibleModels(currentConfig).filter((m) => m.id.trim()) : [];
    return { providers, currentProvider, currentConfig, currentModels };
  }

  private resolveAvailableModelProviders(providers: ProviderSettings): Array<{ id: ProviderId; name: string; selectedModel: string; models: ModelInfo[] }> {
    const out: Array<{ id: ProviderId; name: string; selectedModel: string; models: ModelInfo[] }> = [];
    if (this.settings?.defaultProvider === DEEPSEEK_WEB_PROVIDER_ID || this.providers?.[DEEPSEEK_WEB_PROVIDER_ID] || this.settings?.deepseekWebStatus === "available") {
      const wc = this.resolveWebProviderConfig(DEEPSEEK_WEB_PROVIDER_ID), wm = wc ? panelVisibleModels(wc).filter((m) => m.id.trim()) : [];
      if (wm.length) out.push({ id: DEEPSEEK_WEB_PROVIDER_ID, name: DEEPSEEK_WEB_PROVIDER_LABEL, selectedModel: wc?.selectedModel ?? wm[0]?.id ?? "", models: wm });
    }
    for (const [id, cfg] of Object.entries(providers)) {
      if (!cfg || id === DEEPSEEK_WEB_PROVIDER_ID) continue;
      const models = panelVisibleModels(cfg).filter((m) => m.id.trim());
      if (models.length) out.push({ id, name: providerLabel(id, providers), selectedModel: cfg.selectedModel, models });
    }
    return out;
  }

  private renderModelSelect(): string {
    const ctx = this.resolveHeaderModelContext();
    if (!ctx) return `<span class="model-fallback">模型</span>`;
    const { providers, currentProvider, currentConfig, currentModels } = ctx;
    const providerName = providerLabel(currentProvider, providers), curModel = currentConfig?.selectedModel ?? "";
    const curLabel = currentModels.find((m) => m.id === curModel)?.label || curModel;
    if (!currentModels.length) return `<span class="model-fallback">${escapeHtml(curModel || "选择模型")}</span>`;

    const trigger = `<summary class="model-trigger" aria-label="切换模型"><span class="model-current"><span class="model-current-text">${escapeHtml(curLabel)}</span></span><span class="model-chevron">${renderKubaiIcon("chevron-down")}</span></summary>`;
    const avail = this.resolveAvailableModelProviders(providers);
    if (avail.length >= 2) {
      const rows = avail.map((p, i) => {
        const exp = this.cascade.providerId === p.id;
        return `<button class="liquid-option cascade-parent-row${p.id === currentProvider ? " active" : ""}${exp ? " is-expanded" : ""}" style="--opt-i: ${i};" data-action="cascade-provider" data-cascade-provider="${escapeAttribute(p.id)}" type="button" role="menuitem" aria-haspopup="listbox" aria-expanded="${exp}"><span class="liquid-option-label">${escapeHtml(p.name)}</span><span class="liquid-option-meta">${p.models.length}</span><span class="cascade-chevron" aria-hidden="true">${renderKubaiIcon("chevron-right")}</span></button>`;
      }).join("");
      return `<details class="model-select-wrap model-menu model-menu-cascade">${trigger}<div class="liquid-menu model-cascade-root" role="menu" aria-label="选择服务商">${rows}</div></details>`;
    }
    const labels = formatModelDisplayLabels(currentModels.map((m) => m.label || m.id)), isWeb = currentProvider === DEEPSEEK_WEB_PROVIDER_ID;
    const opts = currentModels.map((m, i) => {
      const raw = m.label || m.id;
      return renderModelOptionHtml(`${currentProvider}:${m.id}`, isWeb ? providerName : `${providerName} · ${labels.get(raw) ?? raw}`, isWeb ? providerName : `${providerName} · ${raw}`, m.id === curModel, i);
    }).join("");
    return `<details class="model-select-wrap model-menu">${trigger}<div class="liquid-menu" role="listbox" aria-label="切换模型">${opts}</div></details>`;
  }

  private resolveThinkingContext(): { providerId: ProviderId; modelId: string; options: ThinkingOption[]; selectedValue: ModelThinkingLevel; selectedOption: ThinkingOption } | undefined {
    const ctx = this.resolveHeaderModelContext(), modelId = ctx?.currentConfig?.selectedModel;
    if (!ctx || !modelId) return undefined;
    const options = thinkingOptionsForModel(ctx.currentProvider, modelId, ctx.currentModels.find((m) => m.id === modelId)?.thinkingLevels);
    if (!options.length) return undefined;
    const saved = this.settings?.modelThinkingLevels?.[`${ctx.currentProvider}:${modelId}`];
    const selectedValue = saved && options.some((o) => o.value === saved) ? saved : defaultThinkingLevelForModel(modelId, options);
    const selectedOption = options.find((o) => o.value === selectedValue) ?? options[0];
    return selectedOption ? { providerId: ctx.currentProvider, modelId, options, selectedValue, selectedOption } : undefined;
  }

  private renderThinkingLevelSelect(): string {
    const tc = this.resolveThinkingContext();
    if (!tc) return "";
    if (tc.providerId === DEEPSEEK_WEB_PROVIDER_ID && tc.options.length === 2) {
      const isOn = tc.selectedValue !== tc.options[0]?.value;
      return `<div class="thinking-toggle${isOn ? " thinking-toggle-on" : ""}" data-action="thinking-toggle" role="switch" aria-checked="${isOn}" aria-label="切换思考等级" tabindex="0"><span class="thinking-icon">${renderKubaiIcon("sparkles")}</span><span class="thinking-track"><span class="thinking-thumb"></span></span><span class="thinking-current">${escapeHtml(tc.selectedOption.label)}</span></div>`;
    }
    const items = tc.options.map((o, i) => {
      const active = o.value === tc.selectedValue;
      return `<button class="liquid-option${active ? " active" : ""}" style="--opt-i: ${i};" data-action="thinking-option" data-value="${escapeAttribute(o.value)}" type="button" role="option" ${active ? 'aria-selected="true"' : ""}><span class="liquid-option-label">${escapeHtml(o.label)}</span>${active ? renderActiveIndicator(true) : ""}</button>`;
    }).join("");
    return `<details class="thinking-menu"><summary class="thinking-trigger" data-action="thinking-trigger"><span class="thinking-icon">${renderKubaiIcon("sparkles")}</span><span class="thinking-current">${escapeHtml(tc.selectedOption.label)}</span><span class="thinking-chevron">${renderKubaiIcon("chevron-down")}</span></summary><div class="liquid-menu" role="listbox" aria-label="思考等级">${items}</div></details>`;
  }

  private renderError(): string {
    const src = this.cache?.source, hasDiag = Boolean(this.fullChain.lastDiagnostic || this.cache?.summaryMeta?.timing || (src && sourceDiagnosticsNeedAttention(src.extractionDiagnostics, src.sourceKind)));
    return `<div class="error-box"><div class="error-head"><span class="error-badge" aria-hidden="true">${renderKubaiIcon("circle-alert", { motion: false })}</span><strong>没能生成摘要</strong></div><p>${escapeHtml(this.error)}</p><div class="error-actions"><button data-action="generate" type="button">重试</button><button class="error-secondary" data-action="settings" type="button">去设置</button>${hasDiag ? `<button class="error-ghost" data-action="open-diagnostic-modal" type="button">诊断信息</button>` : ""}</div></div>`;
  }

  private renderSettingsPanel(): string {
    if (!this.settings || !this.providers) return "";
    const providers = sanitizePanelProviders(this.providers), def = this.settings.defaultProvider;
    const customEntries = Object.entries(providers).filter(([id]) => id !== DEEPSEEK_WEB_PROVIDER_ID);
    const activeEntries = def && def !== DEEPSEEK_WEB_PROVIDER_ID && providers[def] ? [[def, providers[def]] as const] : [];
    const group = (title: string, body: string, cls = "", after = "") => `<section class="settings-group${cls ? ` ${cls}` : ""}"><h2>${title}</h2><div class="settings-card">${body}</div>${after}</section>`;
    const webSection = def === DEEPSEEK_WEB_PROVIDER_ID ? this.renderWebProvidersSettingsGroup() : "";
    return `<section class="panel-settings${this.st.settingsEntering ? " entering" : ""}${this.st.settingsExiting ? " exiting" : ""}" aria-label="设置"><div class="settings-head" data-drag-handle><span class="settings-head-blur" aria-hidden="true"></span><button class="settings-back" data-action="close-panel-settings" type="button">${renderKubaiIcon("chevron-left")}返回</button><span class="settings-sync-status${this.st.settingsSaveFeedback ? " visible" : ""}" role="status" aria-live="polite" data-settings-sync-status>${renderKubaiIcon("check", { motion: false })}<span>已保存</span></span></div>${
      group("通用", `<div class="settings-row"><span>外观</span>${renderSegmentedControl({ name: "themeMode", ariaLabel: "外观", value: this.settings.themeMode, options: [{ value: "auto", label: "自动" }, { value: "light", label: "浅色" }, { value: "dark", label: "深色" }] })}</div>${renderPanelSwitch("autoSummarize", "打开时自动生成", this.settings.autoSummarize ?? true)}`)
    }${
      group("AI 服务", `<div class="settings-row"><span>默认服务商</span>${renderSettingsSelect("defaultProvider", def, [{ value: DEEPSEEK_WEB_PROVIDER_ID, label: DEEPSEEK_WEB_PROVIDER_LABEL }, ...customEntries.map(([id, c]) => ({ value: id, label: c.name || id })), { value: "__add_custom_provider__", label: "添加服务商", isAction: true, icon: "plus" }], undefined, "settings-provider-control")}</div>`, "settings-group-provider", `${webSection}<div class="custom-provider-list">${activeEntries.map(([id, c]) => this.renderCustomProviderGroup(id, c)).join("")}</div>`)
    }${
      group("摘要", `<div class="settings-row stacked"><span>摘要详细程度</span>${renderSegmentedControl({ name: "summaryOutputCompressionMode", ariaLabel: "摘要详细程度", value: this.settings.summaryOutputCompressionMode ?? "off", options: [{ value: "off", label: "完整" }, { value: "lite", label: "标准" }, { value: "full", label: "精简" }, { value: "ultra", label: "极简" }] })}</div>`)
    }${
      group("字幕", `<div class="settings-row"><span>翻译为</span>${renderSegmentedControl({ name: "subtitleTranslationTarget", ariaLabel: "翻译为", value: this.settings.subtitleTranslationTarget ?? "zh-Hans", options: [{ value: "zh-Hans", label: "简体中文" }, { value: "en", label: "英语" }] })}</div>`)
    }${
      group("快捷键", `<div class="settings-row shortcut-row"><span>快捷键</span><div class="shortcut-controls"><input class="shortcut-display" readonly data-panel-command-shortcut="${SUMMARY_SHORTCUT_COMMAND}" value="${escapeAttribute(this.commandShortcuts[SUMMARY_SHORTCUT_COMMAND] || "未设置")}" aria-label="快捷键" /><button class="icon-mini shortcut-link" data-action="open-extension-shortcuts" type="button" aria-label="打开浏览器快捷键设置">${renderKubaiIcon("external-link")}</button></div></div>`, "settings-group-shortcut")
    }${
      group("数据", `<label class="settings-row"><span>保留页数</span><input type="number" min="1" max="500" step="1" data-panel-setting="pageCacheLimit" value="${this.settings.pageCacheLimit ?? 100}" /></label><div class="settings-row"><span>这一页的摘要</span><button class="settings-pill-action ${this.st.settingsDataFeedback === "current-cache" ? "success" : ""}" data-action="clear-current-page-cache" type="button">${this.st.settingsDataFeedback === "current-cache" ? "已清除" : "清除"}</button></div><div class="settings-row"><span>全部摘要与正文</span><span class="panel-popconfirm-anchor"><button class="settings-pill-action${this.st.settingsDataFeedback === "all-cache" ? " success" : ""}${this.st.popconfirmOpen ? " confirming" : ""}" data-action="clear-summary-cache" type="button" aria-haspopup="dialog" aria-expanded="${this.st.popconfirmOpen}">${this.st.settingsDataFeedback === "all-cache" ? "已清除" : "清除"}</button>${this.st.popconfirmOpen ? CLEAR_ALL_POPCONFIRM_HTML : ""}</span></div>`)
    }</section>`;
  }

  private renderCustomProviderGroup(providerId: ProviderId, config: ProviderSettings[ProviderId]): string {
    const keyVis = this.caches.visibleKeys.has(providerId), idAttr = escapeAttribute(providerId);
    const openAttr = this.caches.collapsedGroups.has(providerId) ? "" : " open", candAttr = this.providerModelMenu.pickerOpenProviderId === providerId ? ' data-provider-model-candidates-open="true"' : "";
    const models = panelVisibleModels(config), listH = models.length > 0 ? providerModelListHeight(models.length) : 38;
    return `<details class="custom-provider-group" data-custom-provider="${idAttr}"${candAttr}${openAttr}><summary class="custom-provider-summary"><span class="custom-provider-title">${escapeHtml(config.name || "服务商")}</span><span class="custom-provider-actions"><button class="icon-mini danger" data-action="delete-custom-provider" data-provider="${idAttr}" type="button" aria-label="删除服务商">${renderKubaiIcon("trash")}</button><span class="custom-provider-chevron">${renderKubaiIcon("chevron-down")}</span></span></summary><div class="settings-card custom-provider-card"><label class="settings-row"><span>名称</span><input data-panel-provider-field="${idAttr}.name" value="${escapeAttribute(config.name || "")}" placeholder="例如：DeepSeek" /></label><label class="settings-row"><span>服务地址</span><input data-panel-provider-field="${idAttr}.baseUrl" value="${escapeAttribute(config.baseUrl ?? "")}" placeholder="https://api.example.com/v1" /></label><label class="settings-row"><span>API Key</span><span class="provider-key-control"><input type="${keyVis ? "text" : "password"}" autocomplete="off" data-panel-provider-field="${idAttr}.apiKey" value="${escapeAttribute(config.apiKey)}" placeholder="粘贴服务商提供的 Key" /><button class="icon-mini" data-action="toggle-provider-key" data-provider="${idAttr}" type="button" aria-label="${keyVis ? "隐藏 API Key" : "显示 API Key"}">${renderKubaiIcon(keyVis ? "eye-off" : "eye")}</button></span></label><div class="provider-model-config"><div class="provider-model-head"><span>可用模型</span>${this.providerModelMenu.renderFetchButton(providerId)}<button class="icon-mini" data-action="add-provider-model" data-provider="${idAttr}" type="button" aria-label="添加模型">${renderKubaiIcon("plus")}</button></div><div class="provider-model-list" style="--provider-model-list-height: ${listH}px;">${this.providerModelMenu.renderModelListContent(providerId, models)}</div></div></div></details>`;
  }

  private renderWebProvidersSettingsGroup(): string {
    const pid = DEEPSEEK_WEB_PROVIDER_ID, stored = this.providers?.[pid], models = stored?.models ?? DEEPSEEK_WEB_MODELS;
    const selected = stored?.selectedModel || DEEPSEEK_WEB_MODELS[0]?.id || "", labels = formatModelDisplayLabels(models.map((m) => m.label || m.id));
    const opts = models.map((m) => { const raw = m.label || m.id; return { value: m.id, label: labels.get(raw) ?? raw, ariaLabel: raw }; });
    const statusText = this.settings?.deepseekWebStatus === "available" ? "状态：已连接" : this.settings?.deepseekWebStatus === "unavailable" ? "状态：不可用" : "状态：未检测";
    return `<section class="settings-group settings-group-web"><h2>浏览器登录</h2><div class="settings-card settings-card-${pid}"><div class="settings-row ${pid}-status-row"><span>${escapeHtml(DEEPSEEK_WEB_PROVIDER_LABEL)} · ${statusText}</span><button class="icon-mini${this.st.probeFeedback ? ` ${this.st.probeFeedback}` : ""}" data-action="refresh-deepseek-web" type="button" aria-label="重新检查登录状态">${renderStatusIcon(this.st.probeFeedback)}</button></div><div class="settings-row"><span>模型</span>${renderSettingsSelect(`providerModel:${pid}`, selected, opts, `data-panel-provider-model="${pid}"`)}</div></div></section>`;
  }

  private renderFloatingActionDock(actionsHtml: string, statusText?: string): string {
    const expanded = Boolean(statusText);
    const statusHtml = expanded
      ? `<span class="dock-status-track"><span class="dock-status-wing" role="status" aria-live="polite">${renderDockStatusRing()}<span class="dock-status-text">${escapeHtml(statusText!)}</span></span><span class="dock-status-divider" aria-hidden="true"></span></span>`
      : "";
    return `<div class="floating-action-dock${expanded ? " is-expanded-status" : ""}" aria-label="${expanded ? "浮窗状态与操作" : "浮窗操作"}">${statusHtml}<span class="dock-actions-wing">${actionsHtml}</span></div>`;
  }

  private renderActionRail(showSummary = true, showSubtitle = false, statusText?: string): string {
    let idx = 0; const style = () => ` style="--dock-action-index: ${idx++};"`;
    const actionsHtml = `${showSummary ? `<button class="dock-action" data-action="copy-summary" type="button" aria-label="${showSubtitle ? "复制字幕" : "复制摘要"}"${style()}>${renderKubaiIcon("copy")}</button>` : ""}${showSummary || showSubtitle ? `<button class="dock-action" data-action="download-summary" type="button" aria-label="${showSubtitle ? "下载字幕" : "下载摘要"}"${style()}>${renderKubaiIcon("download")}</button>` : ""}${showSubtitle ? this.subtitleTransform.renderActions(idx) : ""}`;
    return this.renderFloatingActionDock(actionsHtml, statusText);
  }

  private renderSourceTextActionRail(source: SourcePayload, statusText?: string): string {
    const refreshLabel = isTranscriptSource(source.sourceKind) ? "重新读取字幕" : "重新读取正文";
    let idx = 0; const style = () => ` style="--dock-action-index: ${idx++};"`;
    const refreshCls = `dock-action${this.st.sourceRefresh ? ` source-refresh-${this.st.sourceRefresh}` : ""}`;
    const loadingAttrs = this.st.sourceRefresh === "loading" ? ' disabled aria-busy="true"' : "";
    const actionsHtml = `<button class="${refreshCls}" data-action="refresh-source" type="button" aria-label="${refreshLabel}"${loadingAttrs}${style()}>${renderStatusIcon(this.st.sourceRefresh)}</button><button class="dock-action" data-action="copy-source-text" type="button" aria-label="复制正文"${style()}>${renderKubaiIcon("copy")}</button><button class="dock-action" data-action="download-source-text" type="button" aria-label="下载正文"${style()}>${renderKubaiIcon("download")}</button>`;
    return this.renderFloatingActionDock(actionsHtml, statusText);
  }

  private renderDiagnosticModal(): string {
    return this.diag.text ? `<div class="diagnostic-overlay" data-action="close-diagnostic-modal"><div class="diagnostic-modal" role="dialog" aria-modal="true" aria-labelledby="ym-diagnostic-title"><div class="diagnostic-modal-header"><h3 id="ym-diagnostic-title">诊断信息</h3><button class="icon-button" data-action="close-diagnostic-modal" type="button" aria-label="关闭">${renderKubaiIcon("x")}</button></div><pre class="diagnostic-modal-body">${escapeHtml(this.diag.text)}</pre><div class="diagnostic-modal-footer"><button class="icon-button" data-action="copy-diagnostic-modal" type="button">${renderKubaiIcon("copy")}复制</button></div></div></div>` : "";
  }

  private async openDiagnosticModal(trigger?: HTMLElement): Promise<void> {
    this.clearTimer("diagnosticClose");
    const active = this.root.activeElement;
    this.diag.returnFocus = trigger instanceof HTMLElement ? trigger : active instanceof HTMLElement ? active : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.diag.epoch += 1; this.diag.open = true;
    this.diag.text = formatUserVisibleDiagnosticPackage({ cache: this.cache, diagnostic: this.fullChain.lastDiagnostic, providerDiagnostics: buildPanelProviderDiagnostics(this.cache?.summaryMeta?.providerId, this.providers, this.settings) });
    const panel = this.q(".panel");
    if (!panel) this.render();
    else {
      panel.classList.add("has-modal"); panel.setAttribute("aria-hidden", "true"); panel.inert = true;
      this.q(".diagnostic-overlay")?.remove();
      if (this.diag.text) { const ov = this.createElementFromHtml(this.renderDiagnosticModal()); panel.after(ov); applyNoTranslate(ov); }
    }
    this.bindDiagnosticModalInteractions();
    this.q<HTMLButtonElement>(".diagnostic-modal [data-action='close-diagnostic-modal']")?.focus({ preventScroll: true });
  }

  private closeDiagnosticModal(options: { immediate?: boolean; restoreFocus?: boolean } = {}): void {
    const overlay = this.q(".diagnostic-overlay"), panel = this.q(".panel");
    if (!this.diag.open && !overlay && !this.caches.timers.has("diagnosticClose") && !panel?.classList.contains("has-modal") && !panel?.inert) return;
    this.clearTimer("diagnosticClose"); this.diag.epoch += 1;
    const ret = this.diag.returnFocus; this.diag.returnFocus = undefined; this.diag.open = false;
    panel?.classList.remove("has-modal"); panel?.removeAttribute("aria-hidden"); if (panel) panel.inert = false;
    this.exitAnimated(overlay, "closing", MENU_CLOSE_MS, "diagnosticClose", () => {
      this.diag.text = ""; overlay?.remove();
      if (options.restoreFocus !== false && ret && (ret.isConnected || this.root.contains(ret))) ret.focus({ preventScroll: true });
    }, options.immediate);
  }

  private bindDiagnosticModalInteractions(): void {
    const modal = this.q(".diagnostic-modal"), body = modal?.querySelector<HTMLElement>(".diagnostic-modal-body");
    if (!modal || !body) return;
    const sync = () => { modal.classList.toggle("body-scrolled-top", body.scrollTop > 1); modal.classList.toggle("body-scrolled-bottom", body.scrollTop + body.clientHeight < body.scrollHeight - 1); };
    body.addEventListener("scroll", sync, { passive: true }); sync();
  }

  private async copyDiagnosticModalText(): Promise<void> {
    if (!this.diag.text) return;
    const epoch = this.diag.epoch;
    try {
      await writeClipboard(this.diag.text);
      if (!this.diag.open || epoch !== this.diag.epoch) return;
      this.closeDiagnosticModal(); this.renderToast("诊断信息已复制", "success");
    } catch {
      if (!this.diag.open || epoch !== this.diag.epoch) return;
      const btn = this.q<HTMLButtonElement>(".diagnostic-modal [data-action='copy-diagnostic-modal']");
      if (btn) {
        window.clearTimeout(Number(btn.dataset.feedbackTimer || 0)); btn.classList.remove("success"); btn.classList.add("failure");
        setTrustedInnerHTML(btn, `${renderKubaiIcon("x")}复制失败，重试`);
        btn.dataset.feedbackTimer = String(window.setTimeout(() => { btn.classList.remove("failure"); setTrustedInnerHTML(btn, `${renderKubaiIcon("copy")}复制`); delete btn.dataset.feedbackTimer; }, 1800));
      }
      this.renderToast("复制失败", "error");
    }
  }

  private renderEmpty(): string {
    const src = this.cache?.source, meta = readPageMeta(document, location.href);
    const siteName = src?.site?.trim() || meta.site || (location.hostname || "").replace(/^www\./i, "") || "当前页面";
    const title = (src?.title || document.title || "").trim() || siteName, icon = src?.favicon?.trim() || meta.favicon;
    const cover = src?.cover?.trim() || meta.cover, count = src?.text ? formatCharacterCount(src.text.length) : undefined;
    const known = cover ? this.caches.covers.get(cover) : undefined, coverSrc = known ?? cover;
    const coverHtml = coverSrc && known !== null
      ? `<img class="empty-cover-img is-loading" src="${escapeAttribute(coverSrc)}" alt="" draggable="false" /><span class="empty-cover-fallback" data-cover-fallback hidden>${renderEmptyCoverArt()}</span>`
      : `<span class="empty-cover-fallback" data-cover-fallback>${renderEmptyCoverArt()}</span>`;
    return `<div class="empty-stack"><div class="empty"><div class="empty-cover">${coverHtml}</div><div class="empty-info"><div class="empty-site">${icon ? `<img class="empty-site-icon" src="${escapeAttribute(icon)}" alt="" />` : `<span class="empty-site-dot" aria-hidden="true">${renderKubaiIcon("globe", { size: 12, motion: false })}</span>`}<span class="empty-site-name">${escapeHtml(siteName)}</span>${count ? `<span class="empty-site-meta">${escapeHtml(count)}</span>` : ""}</div><p class="empty-title">${escapeHtml(title)}</p></div><button data-action="generate" type="button">生成摘要</button></div></div>`;
  }

  private bindEmptyCoverFallback(): void {
    const img = this.q<HTMLImageElement>(".empty-cover-img");
    if (!img) return;
    const mark = () => { if (img.isConnected) { img.classList.remove("is-loading"); img.classList.add("loaded"); } };
    const url = img.getAttribute("src");
    if (img.complete && img.naturalWidth > 0) mark();
    else { img.addEventListener("load", mark, { once: true }); if (typeof img.decode === "function") void img.decode().then(mark).catch(() => {}); }
    if (!url || url.startsWith("data:")) return;
    img.addEventListener("error", () => void (async () => {
      const dataUrl = this.caches.covers.has(url) ? this.caches.covers.get(url) : await resolveCoverDataUrl(url, fetchSourceBinary);
      if (!this.caches.covers.has(url)) this.caches.covers.set(url, dataUrl ?? null);
      if (dataUrl) { img.src = dataUrl; mark(); }
      else { const fb = img.parentElement?.querySelector<HTMLElement>("[data-cover-fallback]"); img.remove(); if (fb) fb.hidden = false; }
    })(), { once: true });
  }

  private renderSummary(overview: string, sections: SummarySection[], footer = ""): string {
    return `<section class="summary${this.st.summaryRefreshing ? " is-refreshing" : ""}">${this.renderSummaryShell(overview, sections, footer)}</section>`;
  }
  private renderSummaryShell(overview: string, sections: SummarySection[], footer = ""): string {
    return `<div class="summary-shell"><div class="overview"><div class="overview-text">${escapeHtml(stripOverviewLabel(overview))}</div></div><div class="tree">${sections.map((s, i) => this.renderSection(s, i)).join("")}</div>${footer}</div>`;
  }
  private renderSection(section: SummarySection, index: number): string {
    return `<section class="tree-section section-${index % 4}" data-stream-section="${index}"><div class="node major"></div><div class="tree-section-title"><h3>${escapeHtml(section.title)}</h3></div><ul>${section.points.map((p, pi) => this.renderPoint(p, 0, `${index}.${pi}`)).join("")}</ul></section>`;
  }

  private renderPoint(point: SummaryPoint, depth = 0, streamPath?: string): string {
    const tl = depth >= 1 ? this.resolveSummaryPointTimeline(point.text) : undefined, src = tl?.sourceText ?? point.text, text = escapeHtml(src);
    const content = depth >= 1
      ? `<span class="summary-child-jump"><span class="summary-child-jump-text">${text}</span>${tl ? `<span class="summary-child-timestamp">[${escapeHtml(tl.label)}]</span>` : ""}<button class="summary-child-jump-button" data-source-jump="${escapeAttribute(src)}"${tl ? ` data-source-jump-start="${tl.start}"` : ""} type="button" aria-label="${escapeAttribute(tl ? `跳到 ${tl.label}` : "跳到来源")}">${renderKubaiIcon("navigation")}</button></span>`
      : `<span>${text}</span>`;
    const childrenHtml = point.children?.length ? `<ul class="children">${point.children.map((c, ci) => this.renderPoint(c, depth + 1, streamPath ? `${streamPath}.${ci}` : undefined)).join("")}</ul>` : "";
    return `<li${streamPath ? ` data-stream-point="${escapeAttribute(streamPath)}"` : ""}><span class="node minor"></span>${content}${childrenHtml}</li>`;
  }

  private getTimelineMatcher(): TimelineMatcher | undefined {
    const source = this.cache?.source;
    if (!source?.segments?.length) return undefined;
    if (this.caches.matcherSource !== source) { this.caches.matcher = new TimelineMatcher(source.segments); this.caches.matcherSource = source; }
    return this.caches.matcher;
  }

  private resolveSummaryPointTimeline(text: string): { sourceText: string; start: number; label: string } | undefined {
    const source = this.cache?.source;
    if (!source || !isTranscriptSource(source.sourceKind)) return undefined;
    const sourceText = text.replace(/\s*(?:\[(?:\d+:)?\d{1,2}:\d{2}\]|（(?:\d+:)?\d{1,2}:\d{2}）|\((?:\d+:)?\d{1,2}:\d{2}\))\s*$/u, "").trim();
    const seg = this.getTimelineMatcher()?.match(sourceText);
    return seg && Number.isFinite(seg.start) && seg.start >= 0 ? { sourceText, start: seg.start, label: formatTimestamp(seg.start) } : undefined;
  }

  private renderStreamPreview(): string {
    const { previewSummary, previewDraft, previewOverview, previewChunkProgress } = this.summaryStream;
    if (previewSummary) return this.renderSummary(previewSummary.overview, previewSummary.sections);
    if (previewDraft) return this.renderSummary(stripOverviewLabel(previewDraft.overview).trim() || "正在生成…", previewDraft.sections.filter((s) => s.points.length > 0), `<div class="summary-tree-loading">${renderStreamingSparkle()}</div>`);
    if (previewOverview?.trim()) return `<section class="summary summary-stream-overview"><div class="overview"><div class="overview-text">${escapeHtml(stripOverviewLabel(previewOverview))}</div></div><div class="summary-tree-loading">${renderStreamingSparkle()}</div></section>`;
    if (previewChunkProgress) return `<section class="summary summary-stream-overview summary-stream-pending" role="status" aria-label="正在生成摘要"><div class="overview"><div class="overview-text">${escapeHtml(formatChunkProgressText(previewChunkProgress))}</div></div><div class="summary-tree-loading">${renderStreamingSparkle()}</div></section>`;
    return `<section class="summary summary-stream-overview summary-stream-pending" role="status" aria-label="正在生成摘要"><div class="overview"><div class="overview-text">${renderStreamingSparkle()}</div></div></section>`;
  }

  private bindEvents(): void {
    const instantBindings: Array<[string, (btn: HTMLElement) => void, boolean?]> = [
      ["close", () => this.close()],
      ["refresh", (b) => { this.st.topAction = "refresh"; b.classList.add("spinning"); this.setTimer("topAction", 260, () => { this.st.topAction = undefined; this.q("[data-action='refresh']")?.classList.remove("spinning"); }); void this.regenerateSummaryWithoutClearing(); }, true],
      ["generate", () => void this.generateSummary()],
      ["copy-summary", () => void this.exportActiveContent("copy")],
      ["download-summary", () => void this.exportActiveContent("download")],
      ["open-translation-targets", () => { if (!this.subtitleTransform.translation) return; const top = this.q(".subtitle-view")?.scrollTop ?? this.lastSubtitleScrollTop; this.subtitleTransform.reset(); this.renderContentPreservingScroll(top); }],
      ["translate-subtitles", (b) => { if (!b.hasAttribute("disabled")) void this.subtitleTransform.translate(); }, true],
      ["locate-subtitle", () => { this.syncActiveSubtitleToVideo({ forceScroll: true }); this.flashActionFeedback("locate-subtitle", "success"); }],
      ["close-panel-settings", () => this.closeSettingsPanel()],
      ["clear-current-page-cache", () => void (async () => { await clearPageCache(this.cache?.source.url ?? location.href); this.cache = undefined; this.startSettingsFeedback("current-cache"); })()],
      ["clear-summary-cache", () => this.toggleClearAllPopconfirm()],
      ["open-extension-shortcuts", () => void openExtensionShortcuts()],
      ["refresh-deepseek-web", () => void this.probeDeepSeekWebFromSettings(true)]
    ];
    for (const [action, fn, multi] of instantBindings) {
      const sel = `[data-action='${action}']`;
      if (multi) this.qa(sel).forEach((b) => attachButtonWithInstantFeedback(b, () => fn(b)));
      else { const b = this.q(sel); if (b) attachButtonWithInstantFeedback(b, () => fn(b)); }
    }

    const switchTab = (next: ContentView) => {
      if (this.activeView === next) return;
      const tabs = this.q(".tabs"), tr = tabs?.querySelector<HTMLElement>(".tab.active")?.getBoundingClientRect();
      if (tabs && tr && tr.width > 0) this.st.tabRect = { left: tr.left - tabs.getBoundingClientRect().left, width: tr.width };
      const curScroller = this.q(this.activeView === "subtitle" ? ".subtitle-view" : ".summary:not(.subtitle-view)");
      if (curScroller) { if (this.activeView === "subtitle") { this.lastSubtitleScrollTop = curScroller.scrollTop; this.sub.lastManualScrollAt = Date.now(); } else this.lastSummaryScrollTop = curScroller.scrollTop; }
      this.activeView = next; this.st.tabNavDir = next === "subtitle" ? "forward" : "backward"; this.st.contentViewEntering = true;
      if (next === "subtitle") { this.sub.lastManualScrollAt = Date.now(); this.renderContentPreservingScroll(this.lastSubtitleScrollTop); } else this.render();
    };
    this.q("[data-action='view-summary']")?.addEventListener("click", () => switchTab("summary"));
    this.q("[data-action='view-subtitle']")?.addEventListener("click", () => switchTab("subtitle"));
    this.bindHeaderModelEvents();
    this.qa("[data-action='settings']").forEach((b) => b.addEventListener("click", () => this.openSettingsPanel()));
    this.q("[data-drag-handle]")?.addEventListener("pointerdown", (e) => this.geometry.startDrag(e as PointerEvent));
    this.bindRootDelegatedEvents();

    const panel = this.q(".panel");
    if (panel) this.qa(".top-actions, .floating-action-dock").forEach((g) => bindIconTooltipGroup(g, panel));
    const scroller = this.q(".panel-settings, .summary, .subtitle-view, .source-text-view");
    scroller?.addEventListener("scroll", () => this.handleSummaryScroll(scroller), { passive: true });
    scroller?.addEventListener("wheel", (e) => this.containSummaryWheel(e), { passive: false });
    this.qa(".settings-select-menu").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m) { e.preventDefault(); e.stopPropagation(); } }));
    this.qa<HTMLDetailsElement>(".custom-provider-group").forEach((g) => g.addEventListener("toggle", () => { if (g.open && !prefersReducedMotion()) { g.setAttribute("data-provider-revealing", "true"); clearMotionAttribute(g, "data-provider-revealing", 160); } }));
    if (scroller) this.updateScrollFadeState(scroller);
    if (this.diag.open) this.bindDiagnosticModalInteractions();
    if (this.st.popconfirmOpen) this.bindPopconfirmDismiss();
    this.ensureSubtitlePlaybackTracking();
    if (!this.st.docResizeBound) {
      this.st.docResizeBound = true;
      document.addEventListener("pointermove", (e) => { if (this.element.getAttribute("data-open") === "true") this.updateResizeCursor(e); }, { passive: true });
      document.addEventListener("pointerdown", (e) => { if (this.element.getAttribute("data-open") === "true") this.startResize(e); });
    }
    if (!this.st.shortcutBound) {
      this.st.shortcutBound = true;
      window.addEventListener("focus", () => void this.refreshCommandShortcutsInSettings());
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void this.refreshCommandShortcutsInSettings(); });
    }
  }

  private updateResizeCursor(event: PointerEvent): void { this.geometry.updateResizeCursor(event); }
  private startResize(event: PointerEvent): void { this.geometry.startResize(event); }

  private bindRootDelegatedEvents(): void {
    if (this.st.rootEventsBound) return;
    this.st.rootEventsBound = true;
    this.kubaiMotion = bindKubaiHoverMotion(this.root, (name) => KUBAI_ICONS[name as KubaiIconName]?.fx);

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement, origin = event.composedPath()[0] instanceof Element ? (event.composedPath()[0] as Element) : target;
      for (const [sel, trigSel, keepSel] of [[".model-menu", ".model-trigger", ".cascade-submenu"], [".thinking-menu", ".thinking-trigger", ""]] as const) {
        const openMenu = this.q<HTMLDetailsElement>(`${sel}[open]`);
        if (!openMenu) continue;
        const inside = target.closest(sel);
        if (inside && target.closest(trigSel)) { event.preventDefault(); this.closeDetailsMenu(openMenu); return; }
        if (!inside && (!keepSel || !target.closest(keepSel))) this.closeDetailsMenu(openMenu);
      }
      const clickedSelect = target.closest<HTMLDetailsElement>(".settings-select");
      this.qa<HTMLDetailsElement>(".settings-select[open]").forEach((s) => { if (s !== clickedSelect) this.closeDetailsMenu(s); });
      if (clickedSelect && !clickedSelect.open) this.queueFloatingDetailsMenuPosition(clickedSelect);
      if (this.st.popconfirmOpen && !target.closest(".panel-popconfirm, [data-action='clear-summary-cache']")) this.closeClearAllPopconfirm({ restoreFocus: false });
      if (origin.classList.contains("settings-select-menu")) { event.preventDefault(); event.stopPropagation(); return; }
      if (this.providerModelMenu.pickerOpenProviderId && !target.closest(".provider-model-candidates, [data-action='fetch-provider-models'], [data-action='delete-provider-model']")) this.providerModelMenu.closeCandidates();

      const cascadeOpt = origin.closest<HTMLElement>(".cascade-submenu [data-action='model-option']");
      if (cascadeOpt?.dataset.value) { event.preventDefault(); event.stopPropagation(); this.closeDetailsMenu(this.q<HTMLDetailsElement>(".model-menu[open]")); void this.switchModel(cascadeOpt.dataset.value); return; }
      const panelOpt = origin.closest<HTMLElement>("[data-action='panel-select-option']");
      if (panelOpt?.dataset.settingKey && panelOpt.dataset.value) { this.selectPanelOption(panelOpt.dataset.settingKey, panelOpt.dataset.value, panelOpt.textContent?.trim() || panelOpt.dataset.value); return; }
      const el = target.closest<HTMLElement>("[data-action]");
      if (el?.dataset.action && this.dispatchDelegatedAction(el, target, event)) return;

      const jump = target.closest<HTMLElement>("[data-source-jump]");
      if (jump?.dataset.sourceJump) {
        const parsed = jump.dataset.sourceJumpStart === undefined ? Number.NaN : Number(jump.dataset.sourceJumpStart);
        const start = Number.isFinite(parsed) && parsed >= 0 ? parsed : this.getTimelineMatcher()?.match(jump.dataset.sourceJump)?.start;
        const video = document.querySelector("video");
        if (start !== undefined && video) { try { video.currentTime = start; this.syncActiveSubtitleToVideo({ forceScroll: true }); return; } catch { /* fallback */ } }
        scrollPageTextIntoView(jump.dataset.sourceJump);
        return;
      }
      const seek = target.closest<HTMLElement>("[data-seek]");
      if (seek?.dataset.seek) { const v = document.querySelector("video"); if (v) { try { v.currentTime = Number(seek.dataset.seek); this.syncActiveSubtitleToVideo({ forceScroll: true }); } catch { /* ignore */ } } }
    });

    this.root.addEventListener("toggle", (event) => {
      const d = event.target as HTMLDetailsElement;
      if (d.matches?.(".custom-provider-group")) { const id = d.dataset.customProvider; if (id) { if (d.open) this.caches.collapsedGroups.delete(id); else this.caches.collapsedGroups.add(id); } return; }
      if (d.matches?.(".model-menu, .thinking-menu, .settings-select")) {
        if (d.open) this.queueFloatingDetailsMenuPosition(d);
        else { detachFloatingMenuListeners(d); if (d.classList.contains("model-menu") && this.root.contains(d)) this.closeCascadeSubmenu(true); }
      }
    }, true);

    this.root.addEventListener("keydown", (raw) => {
      const event = raw as KeyboardEvent, modal = this.q(".diagnostic-modal");
      if (this.diag.open && modal) { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); this.closeDiagnosticModal(); } else trapFocusInContainer(event, modal); return; }
      if (event.key === "Escape") {
        if (this.st.popconfirmOpen) { event.preventDefault(); event.stopPropagation(); this.closeClearAllPopconfirm({ restoreFocus: true }); return; }
        if (this.providerModelMenu.pickerOpenProviderId) { event.preventDefault(); event.stopPropagation(); this.providerModelMenu.closeCandidates({ restoreFocus: true }); return; }
      }
      const target = event.target instanceof Element ? event.target : null, submenu = target?.closest<HTMLElement>(".cascade-submenu");
      if (submenu && this.handleCascadeSubmenuKeydown(event, submenu)) return;
      const details = target?.closest<HTMLDetailsElement>(".model-menu, .thinking-menu, .settings-select");
      if (details) {
        const isCascade = details.classList.contains("model-menu-cascade");
        handleDetailsMenuKeydown(event, details, {
          onClose: (el) => this.closeDetailsMenu(el), onOpen: (el) => positionFloatingDetailsMenu(el, this.root, (m) => this.closeDetailsMenu(m)),
          onExpandCascade: isCascade ? (opt) => Boolean(opt.dataset.cascadeProvider && (this.openCascadeSubmenu(opt.dataset.cascadeProvider, true), true)) : undefined,
          onCollapseCascade: isCascade ? () => Boolean(this.cascade.providerId && (this.closeCascadeSubmenu(false), true)) : undefined
        });
      }
    });

    const onSettingsField = (event: Event, isInput: boolean) => {
      const t = event.target as HTMLElement;
      if (!t.closest(".panel-settings") || !t.matches("input")) return;
      const input = t as HTMLInputElement;
      if (input.classList.contains("provider-model-search") || (isInput && (input.type === "checkbox" || input.type === "hidden"))) return;
      if (isInput && input.dataset.panelProviderField?.endsWith(".name")) this.syncCustomProviderNameInPlace(input.dataset.panelProviderField.slice(0, -5), input.value.trim() || "服务商");
      void this.savePanelSettings({ feedback: true, render: false });
    };
    this.root.addEventListener("change", (e) => onSettingsField(e, false));
    this.root.addEventListener("input", (e) => onSettingsField(e, true));
  }

  private dispatchDelegatedAction(el: HTMLElement, target: HTMLElement, event: Event): boolean {
    const stop = () => { event.preventDefault(); event.stopPropagation(); }, p = el.dataset.provider;
    const handlers: Record<string, () => boolean> = {
      "cancel-clear-summary-cache": () => (stop(), this.closeClearAllPopconfirm({ restoreFocus: true }), true),
      "confirm-clear-summary-cache": () => (stop(), void (async () => { this.closeClearAllPopconfirm({ immediate: true, restoreFocus: true }); await clearPageCaches(); this.cache = undefined; this.startSettingsFeedback("all-cache"); })(), true),
      "add-provider-model": () => Boolean(p && (this.providerModelMenu.addModel(p), true)),
      "delete-provider-model": () => Boolean(p && el.dataset.index && (stop(), this.providerModelMenu.deleteModel(p, Number(el.dataset.index)), true)),
      "toggle-provider-key": () => Boolean(p && (stop(), this.toggleProviderKey(p), true)),
      "fetch-provider-models": () => Boolean(p && (stop(), this.providerModelMenu.onFetchClick(el, p), true)),
      "add-fetched-provider-model": () => Boolean(p && el.dataset.modelId && (stop(), this.providerModelMenu.addFetched(p, el.dataset.modelId), true)),
      "delete-custom-provider": () => Boolean(p && (stop(), void this.deleteCustomProvider(p), true)),
      "show-source-text": () => {
        if (this.panelView === "content" && !this.sourceTextViewOpen) {
          const cur = this.q(this.activeView === "subtitle" ? ".subtitle-view" : ".summary:not(.subtitle-view)");
          if (cur) { if (this.activeView === "subtitle") this.lastSubtitleScrollTop = cur.scrollTop; else this.lastSummaryScrollTop = cur.scrollTop; }
          this.st.savedContentChromeHidden = this.st.summaryChromeHidden;
        }
        this.clearTimer("sourceTextEnter", "sourceTextExit"); this.sourceTextViewOpen = true; this.lastSourceTextScrollTop = 0; this.st.sourceTextViewEntering = true; this.render();
        const v = this.q(".source-text-view"); if (v) v.scrollTop = 0;
        this.setTimer("sourceTextEnter", SOURCE_TEXT_VIEW_ENTER_MS, () => { this.st.sourceTextViewEntering = false; });
        return true;
      },
      "refresh-source": () => (void this.refreshSource(), true),
      "copy-source-text": () => (void this.exportSourceText("copy"), true),
      "download-source-text": () => (void this.exportSourceText("download"), true),
      "close-source-text-view": () => {
        if (this.sourceTextViewOpen && !this.caches.timers.has("sourceTextExit")) {
          this.clearTimer("sourceTextEnter", "sourceTextExit", "dockHide"); this.st.sourceTextViewEntering = false;
          this.q(".panel")?.classList.remove("dock-hidden");
          this.exitAnimated(this.q(".source-text-view-wrapper"), "exiting", SOURCE_TEXT_VIEW_EXIT_MS, "sourceTextExit", () => {
            this.sourceTextViewOpen = false;
            this.st.summaryChromeHidden = this.st.savedContentChromeHidden;
            this.st.savedContentChromeHidden = false;
            this.renderContentPreservingScroll(this.activeView === "subtitle" ? this.lastSubtitleScrollTop : this.lastSummaryScrollTop);
          });
        }
        return true;
      },
      "open-diagnostic-modal": () => (void this.openDiagnosticModal(el), true),
      "close-diagnostic-modal": () => !target.closest(".diagnostic-modal") || el.matches("button") ? (this.closeDiagnosticModal(), true) : false,
      "copy-diagnostic-modal": () => (void this.copyDiagnosticModalText(), true),
      "setup-deepseek-web": () => (void this.chooseDeepSeekWebAsProvider(), true),
      "setup-custom-provider": () => (this.addCustomProvider(), this.openSettingsPanel(), true)
    };
    return handlers[el.dataset.action ?? ""]?.() ?? false;
  }

  private queueFloatingDetailsMenuPosition(details: HTMLDetailsElement): void {
    const epoch = this.st.overlayEpoch;
    requestAnimationFrame(() => {
      if (!this.isOverlayHostOpen() || epoch !== this.st.overlayEpoch || !this.root.contains(details) || !details.open || details.classList.contains("closing")) { detachFloatingMenuListeners(details); return; }
      positionFloatingDetailsMenu(details, this.root, (target) => this.closeDetailsMenu(target));
    });
  }

  private closeDetailsMenu(menu: HTMLDetailsElement | null | undefined): void {
    if (!menu) return;
    if (!this.root.contains(menu)) { detachFloatingMenuListeners(menu); return; }
    if (menu.classList.contains("model-menu")) this.closeCascadeSubmenu(false);
    if (!menu.hasAttribute("open") || menu.classList.contains("closing")) return;
    detachFloatingMenuListeners(menu);
    if (prefersReducedMotion()) { menu.removeAttribute("open"); menu.classList.remove("closing"); return; }
    menu.classList.add("closing");
    window.setTimeout(() => { menu.removeAttribute("open"); menu.classList.remove("closing"); }, MENU_CLOSE_MS);
  }

  private closeSettingsPanel(): void {
    this.providerModelMenu.closeCandidates({ immediate: true, restoreFocus: false });
    this.closeClearAllPopconfirm({ immediate: true, restoreFocus: false });
    this.clearTimer("settingsExit"); this.st.settingsEntering = false;
    const sp = this.q(".panel-settings");
    this.st.settingsExiting = Boolean(sp && !prefersReducedMotion());
    this.exitAnimated(sp, "exiting", SETTINGS_EXIT_MS, "settingsExit", () => { this.st.settingsExiting = false; this.panelView = "content"; this.render(); });
  }

  private async probeDeepSeekWebFromSettings(force = false): Promise<void> {
    if (!this.settings || (!force && this.settings.deepseekWebStatus === "available") || this.st.probeInFlight) return;
    this.st.probeInFlight = true; this.clearTimer("deepseekProbe"); if (force) this.deepseekProbeGate.start();
    let ok = false;
    try {
      const res = await probeDeepSeekWeb();
      if (!res || typeof res.status !== "string" || typeof res.checkedAt !== "number" || !this.settings) return;
      ok = Boolean(res.ok);
      this.settings = { ...this.settings, deepseekWebStatus: res.status, deepseekWebLastCheckedAt: res.checkedAt, ...(res.ok && res.models?.length ? { deepseekWebModels: res.models } : {}) };
      try { this.providers = await getProviders(); } catch { /* ignore */ }
    } catch { ok = false; } finally {
      this.st.probeInFlight = false;
      if (force) {
        this.deepseekProbeGate.stop(); this.st.probeFeedback = ok ? "success" : "failure";
        this.setTimer("deepseekProbe", 900, () => { this.st.probeFeedback = undefined; this.syncProbeButton(); });
      }
    }
    if (this.panelView === "settings") { this.renderSettingsInPlace(); this.syncProbeButton(); }
  }

  private selectPanelOption(key: string, value: string, label: string): void {
    if (key === "defaultProvider" && value === "__add_custom_provider__") { this.addCustomProvider(); return; }
    const details = Array.from(this.qa<HTMLDetailsElement>(".settings-select")).find((i) => i.dataset.panelSelect === key);
    const input = details?.querySelector<HTMLInputElement>("input[type='hidden']"), trig = details?.querySelector<HTMLElement>(".settings-select-label");
    if (input) input.value = value; if (trig) trig.textContent = label;
    details?.querySelectorAll<HTMLElement>("[data-action='panel-select-option']").forEach((opt) => {
      const active = opt.dataset.value === value, ind = opt.querySelector(".liquid-option-active-indicator");
      opt.classList.toggle("active", active);
      if (active && !ind) opt.append(this.createElementFromHtml(renderActiveIndicator(true))); else if (!active && ind) ind.remove();
    });
    if (details) this.closeDetailsMenu(details);
    if (key === "defaultProvider" && isProviderId(value) && this.settings) {
      const top = this.q(".panel-settings")?.scrollTop ?? 0;
      this.settings = { ...this.settings, defaultProvider: value }; this.renderSettingsInPlace(top);
    }
    void this.savePanelSettings({ feedback: true, render: false });
  }

  private addCustomProvider(): void {
    if (!this.settings || !this.providers) return;
    const draft = addCustomProviderDraft(sanitizePanelProviders(this.providers));
    this.providers = draft.providers; this.settings = { ...this.settings, defaultProvider: draft.providerId };
    this.caches.collapsedGroups.delete(draft.providerId); this.providerModelMenu.menu = undefined;
    this.renderSettingsInPlace(); void this.savePanelSettings({ feedback: false, render: false });
  }

  private async chooseDeepSeekWebAsProvider(): Promise<void> {
    if (!this.settings || !this.providers) return;
    this.settings = { ...this.settings, defaultProvider: DEEPSEEK_WEB_PROVIDER_ID };
    this.providers = { ...this.providers, [DEEPSEEK_WEB_PROVIDER_ID]: this.resolveWebProviderConfig(DEEPSEEK_WEB_PROVIDER_ID)! };
    await saveSettings(this.settings); await saveProviders(this.providers);
    this.panelView = "content"; this.render(); await this.generateSummary();
  }

  private toggleProviderKey(providerId: string): void {
    if (!this.providers?.[providerId]) return;
    this.providers = this.readPanelProviders(sanitizePanelProviders(this.providers));
    if (this.caches.visibleKeys.has(providerId)) this.caches.visibleKeys.delete(providerId); else this.caches.visibleKeys.add(providerId);
    const vis = this.caches.visibleKeys.has(providerId), esc = cssEscape(providerId);
    const input = this.q<HTMLInputElement>(`[data-panel-provider-field="${esc}.apiKey"]`), btn = this.q<HTMLButtonElement>(`[data-action='toggle-provider-key'][data-provider="${esc}"]`);
    if (input) input.type = vis ? "text" : "password";
    if (btn) { btn.classList.remove("pressed"); btn.setAttribute("aria-label", vis ? "隐藏 API Key" : "显示 API Key"); setTrustedInnerHTML(btn, renderKubaiIcon(vis ? "eye-off" : "eye")); }
  }

  private syncCustomProviderNameInPlace(providerId: string, label: string): void {
    const esc = cssEscape(providerId), title = this.q(`[data-custom-provider="${esc}"] .custom-provider-title`), sel = this.q("[data-panel-select='defaultProvider']");
    if (title) title.textContent = label;
    if (!sel) return;
    const opt = sel.querySelector<HTMLElement>(`[data-action='panel-select-option'][data-value="${esc}"] .liquid-option-label`);
    if (opt) opt.textContent = label;
    if (sel.querySelector<HTMLInputElement>("input[type='hidden']")?.value === providerId) {
      const trig = sel.querySelector<HTMLElement>(".settings-select-label"); if (trig) trig.textContent = label;
    }
  }

  private async deleteCustomProvider(providerId: string): Promise<void> {
    if (!this.settings || !this.providers?.[providerId]) return;
    const top = this.q(".panel-settings")?.scrollTop ?? 0, nextProviders = this.readPanelProviders(sanitizePanelProviders(this.providers));
    delete nextProviders[providerId];
    this.providerModelMenu.menu = undefined; this.providerModelMenu.pickerOpenProviderId = undefined;
    this.providers = nextProviders; this.settings = { ...this.settings, defaultProvider: DEEPSEEK_WEB_PROVIDER_ID };
    this.renderSettingsInPlace(top); await saveSettings(this.settings); await saveProviders(nextProviders);
  }

  private handleSummaryScroll(summary: HTMLElement): void {
    const top = summary.scrollTop, isSub = summary.classList.contains("subtitle-view"), isSrc = summary.classList.contains("source-text-view"), isSum = summary.classList.contains("summary") && !isSub;
    const delta = top - (isSub ? this.lastSubtitleScrollTop : isSrc ? this.lastSourceTextScrollTop : isSum ? this.lastSummaryScrollTop : top);
    this.updateScrollFadeState(summary);
    if (summary.classList.contains("panel-settings")) this.syncSettingsHeadScroll(summary);
    if (isSrc) this.q(".source-text-view-header")?.classList.toggle("scrolled", top > 1);
    if (this.activeView === "subtitle" && isSub && !this.sub.autoScrolling) this.sub.lastManualScrollAt = Date.now();
    if (top <= 0 || delta < -6) this.setSummaryChromeHidden(false);
    else if (delta > 6 && top > 50) { const maxTop = summary.scrollHeight - summary.clientHeight; if (maxTop <= 0 || maxTop > CHROME_COLLAPSE_HEIGHT) this.setSummaryChromeHidden(true); }
    if (isSub) this.lastSubtitleScrollTop = top; else if (isSrc) this.lastSourceTextScrollTop = top; else if (isSum) this.lastSummaryScrollTop = top;
    if (!summary.classList.contains("panel-settings") && !this.sub.autoScrolling && Math.abs(delta) >= 4) {
      this.hideDockForScroll();
    }
  }

  private syncSettingsHeadScroll(sp: HTMLElement): void { const s = sp.scrollTop > 4; sp.toggleAttribute("data-scrolled", s); sp.querySelector(".settings-head")?.classList.toggle("scrolled", s); }

  private updateScrollFadeState(el: HTMLElement): void {
    const maxTop = el.scrollHeight - el.clientHeight, panel = this.q(".panel");
    panel?.classList.toggle("scroll-has-overflow", maxTop > 1);
    panel?.classList.toggle("scroll-at-bottom", maxTop <= 1 || el.scrollTop >= maxTop - 1);
  }

  private containSummaryWheel(event: WheelEvent, toggleDock = true): void {
    const el = event.currentTarget;
    if (!(el instanceof HTMLElement)) return;
    const maxTop = el.scrollHeight - el.clientHeight;
    if (toggleDock && !el.classList.contains("panel-settings")) this.updateDockScrollState(event.deltaY);
    if (maxTop <= 0 || (event.deltaY < 0 && el.scrollTop <= 0) || (event.deltaY > 0 && el.scrollTop >= maxTop - 1)) { event.preventDefault(); event.stopPropagation(); }
  }

  private hideDockForScroll(): void {
    const dock = this.q<HTMLElement>(".floating-action-dock");
    if (!dock) return;
    if (this.isDockStatusExpanded() || dock.classList.contains("is-expanded-status") || (this.root.activeElement && dock.contains(this.root.activeElement))) {
      this.st.dockDelta = 0;
      this.clearTimer("dockHide");
      this.setDockScrollHidden(false);
      return;
    }
    this.setDockScrollHidden(true);
    this.setTimer("dockHide", DOCK_SCROLL_IDLE_MS, () => this.setDockScrollHidden(false));
  }

  private updateDockScrollState(deltaY: number): void {
    if (!Number.isFinite(deltaY) || deltaY === 0) return;
    const dock = this.q<HTMLElement>(".floating-action-dock"), panel = this.q(".panel");
    if (this.isDockStatusExpanded() || dock?.classList.contains("is-expanded-status") || (dock && this.root.activeElement && dock.contains(this.root.activeElement))) {
      this.st.dockDelta = 0;
      this.clearTimer("dockHide");
      this.setDockScrollHidden(false);
      return;
    }
    if (panel?.classList.contains("dock-hidden") && Math.abs(deltaY) >= 4) {
      this.st.dockDelta = 0;
      this.hideDockForScroll();
      return;
    }
    if ((this.st.dockDelta > 0 && deltaY < 0) || (this.st.dockDelta < 0 && deltaY > 0)) this.st.dockDelta = 0;
    this.st.dockDelta += deltaY;
    if (Math.abs(this.st.dockDelta) >= DOCK_HIDE_THRESHOLD) {
      this.st.dockDelta = 0;
      this.hideDockForScroll();
    }
  }

  private syncToastBottomOffset(): void {
    const panel = this.q(".panel"), dock = this.q(".floating-action-dock");
    setToastBottomOffset(!dock || !panel || panel.classList.contains("dock-hidden") ? 24 : 32 + (dock.offsetHeight || 46));
  }

  private syncTabsIndicator(animate: boolean): void {
    const tabs = this.q(".tabs"), ind = tabs?.querySelector<HTMLElement>(".tabs-indicator"), active = tabs?.querySelector<HTMLElement>(".tab.active");
    if (!tabs || !ind || !active) return;
    const tr = active.getBoundingClientRect(), nextLeft = tr.width > 0 ? tr.left - tabs.getBoundingClientRect().left : active.offsetLeft, nextWidth = tr.width > 0 ? tr.width : active.offsetWidth;
    const prev = this.st.tabRect; this.st.tabRect = { left: nextLeft, width: nextWidth };
    ind.style.transform = `translateX(${nextLeft}px)`; ind.style.width = `${nextWidth}px`;
    if (animate && prev && !prefersReducedMotion() && typeof ind.animate === "function" && (Math.abs(prev.left - nextLeft) > 0.5 || Math.abs(prev.width - nextWidth) > 0.5)) {
      ind.animate([{ transform: `translateX(${prev.left}px)`, width: `${prev.width}px` }, { transform: `translateX(${nextLeft}px)`, width: `${nextWidth}px` }], { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    }
  }

  private setSummaryChromeHidden(hidden: boolean): void {
    const panel = this.q(".panel");
    if (hidden === this.st.summaryChromeHidden && Boolean(panel?.classList.contains("scrolled")) === hidden) return;
    this.st.summaryChromeHidden = hidden; panel?.classList.toggle("scrolled", hidden);
  }

  private ensureSubtitlePlaybackTracking(): void {
    const video = document.querySelector("video") ?? undefined;
    if (video !== this.trackedVideo) {
      this.trackedVideo?.removeEventListener("timeupdate", this.handleVideoTimeUpdate);
      this.trackedVideo = video; this.trackedVideo?.addEventListener("timeupdate", this.handleVideoTimeUpdate);
    }
    this.syncActiveSubtitleToVideo({ forceScroll: false });
  }

  private readonly handleVideoTimeUpdate = (): void => { this.syncActiveSubtitleToVideo({ forceScroll: false }); };

  private ensureSubtitleItemCache(): HTMLElement[] {
    if (this.sub.items) return this.sub.items;
    const cached: HTMLElement[] = [];
    this.sub.activeEl = undefined;
    const view = this.q(".subtitle-view");
    if (view) {
      const list = view.querySelector<HTMLElement>(".subtitle-list") ?? view;
      for (let i = 0; i < list.children.length; i += 1) {
        const el = list.children[i] as HTMLElement;
        const raw = el.getAttribute("data-subtitle-index");
        if (raw !== null) {
          const idx = Number(raw);
          if (Number.isInteger(idx) && idx >= 0) cached[idx] = el;
          if (el.classList.contains("active")) this.sub.activeEl = el;
        }
      }
      if (cached.length === 0) {
        const items = view.querySelectorAll<HTMLElement>(".subtitle-item[data-subtitle-index]");
        for (let i = 0; i < items.length; i += 1) {
          const el = items[i], idx = Number(el.getAttribute("data-subtitle-index"));
          if (Number.isInteger(idx) && idx >= 0) cached[idx] = el;
          if (el.classList.contains("active")) this.sub.activeEl = el;
        }
      }
    }
    this.sub.items = cached;
    return cached;
  }

  private syncActiveSubtitleToVideo({ forceScroll }: { forceScroll: boolean }): void {
    const video = this.trackedVideo ?? document.querySelector("video");
    if (!video) return;
    const index = this.findActiveSubtitleIndex(video.currentTime);
    if (index < 0) {
      this.sub.activeIndex = -1;
      if (this.sub.activeEl) { this.sub.activeEl.classList.remove("active"); this.sub.activeEl.removeAttribute("aria-current"); this.sub.activeEl = undefined; }
      return;
    }
    const prevIndex = this.sub.activeIndex; this.sub.activeIndex = index;
    // Fast path: unchanged cue & synced DOM element -> 0 DOM queries, 0 DOM writes.
    if (index === prevIndex && this.sub.activeEl && this.sub.items) {
      if (forceScroll) this.scrollActiveSubtitleIntoView(index);
      return;
    }
    const nextEl = this.ensureSubtitleItemCache()[index];
    if (this.sub.activeEl && this.sub.activeEl !== nextEl) { this.sub.activeEl.classList.remove("active"); this.sub.activeEl.removeAttribute("aria-current"); }
    if (nextEl) { nextEl.classList.add("active"); nextEl.setAttribute("aria-current", "true"); }
    this.sub.activeEl = nextEl;
    if (forceScroll || (index !== prevIndex && this.activeView === "subtitle" && Date.now() - this.sub.lastManualScrollAt > 1800)) this.scrollActiveSubtitleIntoView(index);
  }

  private findActiveSubtitleIndex(currentTime: number): number {
    const segs = this.cache?.source.segments, len = segs?.length ?? 0;
    if (!segs || len === 0 || !Number.isFinite(currentTime)) return -1;
    const hit = (i: number) => { const s = segs[i]; return Boolean(s && currentTime >= s.start && (currentTime < (segs[i + 1]?.start ?? s.end) || i === len - 1)); };
    const prev = this.sub.activeIndex;
    if (prev >= 0 && prev < len && hit(prev)) return prev;
    if (prev + 1 >= 0 && prev + 1 < len && hit(prev + 1)) return prev + 1;
    let lo = 0, hi = len - 1, cand = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (segs[mid].start <= currentTime) { cand = mid; lo = mid + 1; } else hi = mid - 1; }
    if (cand >= 0 && hit(cand)) return cand;
    if (len > 1 && segs[0].start > segs[len - 1].start) { for (let i = 0; i < len; i += 1) if (hit(i)) return i; }
    return -1;
  }

  private scrollActiveSubtitleIntoView(index: number): void {
    const item = this.sub.items?.[index] ?? this.q(`.subtitle-item[data-subtitle-index="${index}"]`);
    if (!item?.scrollIntoView) return;
    this.sub.autoScrolling = true;
    item.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    this.setTimer("autoScrollSubtitle", 250, () => { this.sub.autoScrolling = false; });
  }

  private openSettingsPanel(): void {
    this.st.settingsExiting = false; this.st.settingsEntering = true; this.providerModelMenu.pickerOpenProviderId = undefined;
    this.clearTimer("sourceTextEnter", "sourceTextExit", "dockHide"); this.st.sourceTextViewEntering = false; this.sourceTextViewOpen = false;
    this.st.savedContentChromeHidden = false; this.setSummaryChromeHidden(false); this.q(".panel")?.classList.remove("dock-hidden");
    this.panelView = "settings"; this.render(); void this.refreshCommandShortcutsInSettings(); void this.probeDeepSeekWebFromSettings();
  }

  private renderToast(text: string, kind: "info" | "success" | "error" = "info"): void {
    showToast(text, kind);
    if (navigator.vibrate) { try { if (kind === "success") navigator.vibrate(10); else if (kind === "error") navigator.vibrate([10, 50, 10]); } catch { /* ignore */ } }
  }

  private startSettingsFeedback(kind: "save" | DataFeedbackKind): void {
    if (kind === "save") {
      this.st.settingsSaveFeedback = true;
      const sync = (v: boolean) => { const b = this.q("[data-settings-sync-status]"); b?.classList.toggle("visible", v); b?.toggleAttribute("data-visible", v); };
      sync(true); this.setTimer("settingsSync", 1200, () => { this.st.settingsSaveFeedback = false; sync(false); });
      return;
    }
    this.st.settingsDataFeedback = kind;
    const syncBtn = (active: boolean) => { const btn = this.q<HTMLButtonElement>(kind === "current-cache" ? "[data-action='clear-current-page-cache']" : "[data-action='clear-summary-cache']"); if (btn) { btn.classList.toggle("success", active); btn.textContent = active ? "已清除" : "清除"; } };
    syncBtn(true); this.setTimer("settingsFeedback", 1200, () => { this.st.settingsDataFeedback = undefined; syncBtn(false); });
  }

  private async exportSourceText(mode: "copy" | "download"): Promise<void> {
    if (mode === "download" && this.q("[data-action='download-source-text']")?.dataset.feedbackTimer) return;
    const exp = resolveSourceTextExport(this.cache?.source, document.title);
    if (!exp) return;
    const action = mode === "copy" ? "copy-source-text" : "download-source-text";
    try {
      if (mode === "copy") await writeClipboard(exp.content); else triggerFileDownload(exp.filename, exp.content, exp.mime);
      this.flashActionFeedback(action, "success");
    } catch { this.flashActionFeedback(action, "failure"); }
  }

  private async exportActiveContent(mode: "copy" | "download"): Promise<void> {
    const isSub = this.activeView === "subtitle";
    const content = isSub
      ? (mode === "copy" ? formatSubtitlePlainText : formatSubtitleSrt)(this.subtitleTransform.visibleSourceSegments(), this.subtitleTransform.visibleTranslatedSegments())
      : formatSummaryMarkdown(this.cache, document.title);
    if (!content) return;
    try {
      if (mode === "copy") { await writeClipboard(content); this.flashActionFeedback("copy-summary", "success"); }
      else {
        triggerFileDownload(isSub ? buildSrtFilename(this.cache?.source.title || document.title) : buildMarkdownFilename(this.cache?.summary?.title || this.cache?.source.title || document.title), content, isSub ? "application/x-subrip;charset=utf-8" : "text/markdown;charset=utf-8");
        this.flashActionFeedback("download-summary", "success");
      }
    } catch { /* silent */ }
  }

  private flashActionFeedback(action: string, kind: "success" | "failure"): void {
    const btn = this.q(`[data-action='${action}']`);
    if (!btn) return;
    window.clearTimeout(Number(btn.dataset.feedbackTimer || 0));
    btn.dataset.feedbackTimer = String(window.setTimeout(() => { btn.classList.remove(kind); setTrustedInnerHTML(btn, renderActionIcon(action)); delete btn.dataset.feedbackTimer; }, 900));
    btn.classList.remove(kind === "success" ? "failure" : "success"); btn.classList.add(kind);
    setTrustedInnerHTML(btn, renderKubaiIcon(kind === "success" ? "check" : "x"));
  }

  private resetSourceDerivedState(options: { preserveSourceTextView?: boolean } = {}): void {
    if (!options.preserveSourceTextView) { this.clearTimer("sourceTextEnter", "sourceTextExit"); this.st.sourceTextViewEntering = false; this.sourceTextViewOpen = false; }
    this.subtitleTransform.reset(); this.sub.activeIndex = -1; this.sub.activeEl = undefined; this.sub.items = undefined;
  }

  private async switchModel(value: string): Promise<void> {
    if (!this.settings || !this.providers) return;
    const [providerId, ...parts] = value.split(":"), modelId = parts.join(":");
    if (!isProviderId(providerId) || !modelId) return;
    this.settings = { ...this.settings, defaultProvider: providerId };
    this.providers = { ...this.providers, [providerId]: providerId === DEEPSEEK_WEB_PROVIDER_ID ? createDeepSeekWebProviderConfig(modelId, this.settings.deepseekWebModels) : { ...this.providers[providerId], selectedModel: modelId } };
    await saveSettings(this.settings); await saveProviders(this.providers);
    const brand = this.q(".brand"), slot = this.q(".thinking-slot");
    if (brand) { brand.querySelectorAll<HTMLDetailsElement>("details").forEach(detachFloatingMenuListeners); this.closeCascadeSubmenu(true); brand.replaceChildren(this.createElementFromHtml(this.renderModelSelect())); }
    if (slot) { slot.querySelectorAll<HTMLDetailsElement>("details").forEach(detachFloatingMenuListeners); const html = this.renderThinkingLevelSelect(); if (html) slot.replaceChildren(this.createElementFromHtml(html)); else slot.replaceChildren(); }
    this.bindHeaderModelEvents(); this.syncLiquidControls(); this.renderToast("模型已切换", "success");
  }

  private bindHeaderModelEvents(): void {
    this.qa("[data-action='model-option']").forEach((b) => b.addEventListener("click", () => void this.switchModel(b.dataset.value ?? "")));
    this.bindCascadeModelMenu();
    this.qa("[data-action='thinking-toggle']").forEach((t) => {
      t.addEventListener("click", () => void this.setThinkingLevel(undefined, false));
      t.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void this.setThinkingLevel(undefined, false); } });
    });
    this.qa("[data-action='thinking-option']").forEach((b) => b.addEventListener("click", () => void this.setThinkingLevel(b.dataset.value ?? "", true)));
  }

  private bindCascadeModelMenu(): void {
    this.cascade.ctrl?.destroy(); this.cascade.ctrl = undefined;
    const menu = this.q<HTMLDetailsElement>(".model-menu.model-menu-cascade"), rootList = menu?.querySelector<HTMLElement>(".model-cascade-root");
    if (!menu || !rootList) return;
    const ctrl = createCascadeMenuController({
      openDelayMs: 220, switchDelayMs: 360, graceMs: 1200,
      onActivate: (id) => { if (this.root.contains(menu) && menu.open && !menu.classList.contains("closing")) this.openCascadeSubmenu(id, false, true); },
      onClose: () => { if (!this.cascade.closing) this.closeCascadeSubmenu(false); }
    });
    this.cascade.ctrl = ctrl;
    rootList.addEventListener("pointermove", (e) => ctrl.pointerMove({ x: e.clientX, y: e.clientY }));
    rootList.addEventListener("pointerleave", (e) => { if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest(".cascade-submenu"))) ctrl.pointerLeave(); });
    rootList.querySelectorAll<HTMLElement>("[data-action='cascade-provider']").forEach((row) => {
      const id = row.dataset.cascadeProvider; if (!id) return;
      row.addEventListener("pointerenter", (e) => { rootList.querySelectorAll<HTMLElement>(".cascade-parent-row").forEach((item) => item.classList.toggle("is-hovered", item === row)); ctrl.pointerEnterProvider(id, { x: e.clientX, y: e.clientY }, e.pointerType); });
      row.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); this.openCascadeSubmenu(id, false); });
    });
  }

  private openCascadeSubmenu(providerId: ProviderId, focusFirst: boolean, requireOpen = false): void {
    const ctx = this.resolveHeaderModelContext(), panel = this.q(".panel"), menu = this.q<HTMLDetailsElement>(".model-menu.model-menu-cascade"), rootList = menu?.querySelector<HTMLElement>(".model-cascade-root");
    if (!ctx || !panel || !menu || !rootList || !this.root.contains(menu) || menu.classList.contains("closing") || (requireOpen && !menu.open)) return;
    const provider = this.resolveAvailableModelProviders(ctx.providers).find((p) => p.id === providerId);
    if (!provider) return;

    this.clearTimer("cascadeClose"); this.cascade.providerId = providerId;
    rootList.querySelectorAll<HTMLElement>(".cascade-parent-row").forEach((r) => { const exp = r.dataset.cascadeProvider === providerId; r.classList.toggle("is-expanded", exp); r.setAttribute("aria-expanded", String(exp)); });
    const labels = formatModelDisplayLabels(provider.models.map((m) => m.label || m.id)), curModel = ctx.currentConfig?.selectedModel ?? "";
    const opts = provider.models.map((m, i) => { const raw = m.label || m.id; return renderModelOptionHtml(`${provider.id}:${m.id}`, labels.get(raw) ?? raw, raw, provider.id === ctx.currentProvider && m.id === curModel, i); }).join("");
    this.q(".panel > .cascade-submenu")?.remove();
    const sub = this.createElementFromHtml(`<div class="cascade-submenu open" role="listbox" aria-label="${escapeAttribute(provider.name)} 模型列表" data-cascade-submenu-provider="${escapeAttribute(providerId)}"><div class="cascade-sub-header"><span>${escapeHtml(provider.name)}</span></div>${opts}</div>`);
    panel.append(sub);

    const pRect = panel.getBoundingClientRect(), rRect = rootList.getBoundingClientRect();
    const rowRect = rootList.querySelector<HTMLElement>(`[data-cascade-provider="${cssEscape(providerId)}"]`)?.getBoundingClientRect() ?? rRect;
    const w = sub.offsetWidth || 224, rightSpace = window.innerWidth - rRect.right - 16, openLeft = rightSpace < w && rRect.left - 16 > rightSpace;
    if (openLeft) sub.setAttribute("data-side", "left");
    sub.style.top = `${pRect.height > 0 ? Math.max(8, Math.round(rowRect.top - pRect.top - 8)) : 54}px`;
    sub.style.left = `${pRect.width > 0 ? Math.round(openLeft ? rRect.left - pRect.left - w - 8 : rRect.right - pRect.left + 8) : 164}px`;
    const sRect = sub.getBoundingClientRect();
    if (sRect.width > 0 && sRect.height > 0) this.cascade.ctrl?.setSubmenuBounds({ left: sRect.left, right: sRect.right, top: sRect.top, bottom: sRect.bottom });
    sub.addEventListener("pointerenter", () => this.cascade.ctrl?.pointerEnterSubmenu());
    sub.addEventListener("pointerleave", (e) => { if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest(".model-cascade-root"))) this.cascade.ctrl?.pointerLeave(); });
    sub.addEventListener("scroll", () => syncScrollFadeAttributes(sub), { passive: true });
    syncScrollFadeAttributes(sub); syncOverflowAttributes(sub, ".liquid-option-label");
    if (focusFirst) { const first = sub.querySelector<HTMLButtonElement>(".liquid-option:not(:disabled)"); first?.classList.add("is-focused"); first?.focus({ preventScroll: true }); }
  }

  private closeCascadeSubmenu(immediate: boolean): void {
    this.clearTimer("cascadeClose"); this.cascade.providerId = undefined;
    if (!this.cascade.closing) { this.cascade.closing = true; try { this.cascade.ctrl?.close(); } finally { this.cascade.closing = false; } }
    this.qa(".cascade-parent-row").forEach((r) => { r.classList.remove("is-expanded", "is-hovered"); r.setAttribute("aria-expanded", "false"); });
    const sub = this.q(".panel > .cascade-submenu");
    if (sub) this.exitAnimated(sub, "closing", MENU_CLOSE_MS, "cascadeClose", () => sub.remove(), immediate);
  }

  private handleCascadeSubmenuKeydown(event: KeyboardEvent, submenu: HTMLElement): boolean {
    const id = submenu.dataset.cascadeSubmenuProvider;
    if (event.key === "ArrowLeft" || event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); this.closeCascadeSubmenu(false);
      if (event.key === "Escape") { this.closeDetailsMenu(this.q<HTMLDetailsElement>(".model-menu[open]")); this.q(".model-menu > .model-trigger")?.focus({ preventScroll: true }); }
      else if (id) this.q(`.cascade-parent-row[data-cascade-provider="${cssEscape(id)}"]`)?.focus({ preventScroll: true });
      return true;
    }
    const items = Array.from(submenu.querySelectorAll<HTMLButtonElement>(".liquid-option:not(:disabled)"));
    if (!items.length) return false;
    const cur = items.findIndex((i) => i === this.root.activeElement || i === event.target);
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : cur < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (cur + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items.forEach((item, i) => item.classList.toggle("is-focused", i === next));
      items[next]?.focus({ preventScroll: true }); items[next]?.scrollIntoView?.({ block: "nearest" });
      return true;
    }
    if ((event.key === "Enter" || event.key === " ") && cur >= 0) { event.preventDefault(); items[cur]?.click(); return true; }
    return false;
  }

  private async setThinkingLevel(explicitValue: string | undefined, closeMenu: boolean): Promise<void> {
    if (!this.settings) return;
    const tc = this.resolveThinkingContext();
    if (!tc) return;
    const nextValue = explicitValue ?? (tc.options.length >= 2 ? (tc.selectedValue !== tc.options[0].value ? tc.options[0].value : tc.options[1].value) : "");
    if (!tc.options.some((o) => o.value === nextValue)) return;
    const nextSettings: Settings = { ...this.settings, modelThinkingLevels: { ...(this.settings.modelThinkingLevels ?? {}), [`${tc.providerId}:${tc.modelId}`]: nextValue as ModelThinkingLevel } };
    this.settings = nextSettings; await saveSettings(nextSettings);
    document.dispatchEvent(new CustomEvent("youmind:settings-updated", { detail: nextSettings }));
    const updated = this.resolveThinkingContext();
    if (updated) {
      const isOn = updated.selectedValue !== updated.options[0]?.value, toggle = this.q("[data-action='thinking-toggle']"), label = this.q(".thinking-current");
      if (toggle) { toggle.setAttribute("aria-checked", String(isOn)); toggle.classList.toggle("thinking-toggle-on", isOn); }
      if (label) label.textContent = updated.selectedOption.label;
      this.qa("[data-action='thinking-option']").forEach((opt) => { const a = opt.dataset.value === updated.selectedValue; opt.classList.toggle("active", a); if (a) opt.setAttribute("aria-selected", "true"); else opt.removeAttribute("aria-selected"); });
    }
    if (closeMenu) this.closeDetailsMenu(this.q<HTMLDetailsElement>(".thinking-menu[open]"));
  }

  private async savePanelSettings(options: { feedback?: boolean; render?: boolean } = {}): Promise<void> {
    if (!this.settings || !this.providers) return;
    const { feedback = true, render = false } = options, top = this.q(".panel-settings")?.scrollTop ?? 0;
    const curProviders = sanitizePanelProviders(this.providers), readVal = (key: string) => this.q<HTMLInputElement>(`[data-panel-setting="${key}"]`)?.value;
    const curDef = curProviders[this.settings.defaultProvider] || this.settings.defaultProvider === DEEPSEEK_WEB_PROVIDER_ID ? this.settings.defaultProvider : "";
    const picked = (readVal("defaultProvider") || curDef) as ProviderId, defaultProvider: ProviderId = curProviders[picked] || picked === DEEPSEEK_WEB_PROVIDER_ID ? picked : "";
    const nextProviders = this.readPanelProviders(curProviders);
    if (defaultProvider === DEEPSEEK_WEB_PROVIDER_ID) {
      nextProviders[DEEPSEEK_WEB_PROVIDER_ID] = createDeepSeekWebProviderConfig(this.q<HTMLInputElement>(`[data-panel-provider-model="${DEEPSEEK_WEB_PROVIDER_ID}"]`)?.value ?? this.providers[DEEPSEEK_WEB_PROVIDER_ID]?.selectedModel ?? DEEPSEEK_WEB_MODELS[0]?.id ?? "", this.settings.deepseekWebModels);
    } else if (this.providers[DEEPSEEK_WEB_PROVIDER_ID]) nextProviders[DEEPSEEK_WEB_PROVIDER_ID] = this.providers[DEEPSEEK_WEB_PROVIDER_ID];
    const rawComp = readVal("summaryOutputCompressionMode"), fbComp = this.settings.summaryOutputCompressionMode ?? "off", rawSub = readVal("subtitleTranslationTarget") ?? "", rawLimit = Number(readVal("pageCacheLimit"));
    const nextSettings: Settings = {
      ...this.settings, defaultProvider, themeMode: (readVal("themeMode") || this.settings.themeMode) as ThemeMode,
      autoSummarize: this.q<HTMLInputElement>('[data-panel-setting="autoSummarize"]')?.checked ?? (this.settings.autoSummarize ?? true),
      summaryOutputCompressionMode: rawComp === "off" || rawComp === "lite" || rawComp === "full" || rawComp === "ultra" ? rawComp : fbComp === "lite" || fbComp === "full" || fbComp === "ultra" ? fbComp : "off",
      subtitleTranslationTarget: isSubtitleTranslationTarget(rawSub) ? rawSub : (this.settings.subtitleTranslationTarget ?? "zh-Hans"),
      pageCacheLimit: clamp(Math.floor(Number.isFinite(rawLimit) ? rawLimit : (this.settings.pageCacheLimit ?? 100)), 1, 500)
    };
    this.settings = nextSettings; this.providers = nextProviders; this.panelView = "settings";
    this.element.setAttribute("data-theme", resolveTheme(nextSettings));
    this.syncLiquidControls();
    if (render) this.renderSettingsInPlace(top);
    await saveSettings(nextSettings); await saveProviders(nextProviders);
    document.dispatchEvent(new CustomEvent("youmind:settings-updated", { detail: nextSettings }));
    if (feedback) this.startSettingsFeedback("save");
  }

  private toggleClearAllPopconfirm(): void {
    if (this.st.popconfirmOpen) { this.closeClearAllPopconfirm({ restoreFocus: true }); return; }
    this.clearTimer("clearAllPopconfirm"); this.st.popconfirmOpen = true;
    const anchor = this.q(".panel-popconfirm-anchor"), trig = anchor?.querySelector<HTMLButtonElement>("[data-action='clear-summary-cache']");
    if (anchor && trig) {
      trig.classList.add("confirming"); trig.setAttribute("aria-expanded", "true"); anchor.querySelector(".panel-popconfirm")?.remove();
      const pop = this.createElementFromHtml(CLEAR_ALL_POPCONFIRM_HTML); anchor.append(pop); this.bindPopconfirmDismiss();
      pop.querySelector<HTMLButtonElement>("[data-action='cancel-clear-summary-cache']")?.focus({ preventScroll: true });
    } else this.renderSettingsInPlace();
  }

  private bindPopconfirmDismiss(): void {
    this.detachPopconfirmListeners();
    const pop = this.q(".panel-popconfirm"); if (!pop) return;
    this.st.detachPopScroll = attachOverlayDismissOnExternalScroll(this.root, pop, () => this.closeClearAllPopconfirm({ restoreFocus: false }));
    const onDown = (e: Event) => { const path = e.composedPath(), trig = this.q("[data-action='clear-summary-cache']"); if (!path.includes(pop) && !(trig && path.includes(trig))) this.closeClearAllPopconfirm({ restoreFocus: false }); };
    document.addEventListener("pointerdown", onDown, true);
    this.st.detachPopPointer = () => document.removeEventListener("pointerdown", onDown, true);
  }

  private detachPopconfirmListeners(): void { this.st.detachPopScroll?.(); this.st.detachPopScroll = undefined; this.st.detachPopPointer?.(); this.st.detachPopPointer = undefined; }

  private closeClearAllPopconfirm(options: { immediate?: boolean; restoreFocus?: boolean } = {}): void {
    this.detachPopconfirmListeners(); this.clearTimer("clearAllPopconfirm"); this.st.popconfirmOpen = false;
    const trig = this.q<HTMLButtonElement>("[data-action='clear-summary-cache']");
    trig?.classList.remove("confirming"); trig?.setAttribute("aria-expanded", "false");
    if (options.restoreFocus && trig?.isConnected) trig.focus({ preventScroll: true });
    const pop = this.q(".panel-popconfirm");
    if (pop) this.exitAnimated(pop, "closing", MENU_CLOSE_MS, "clearAllPopconfirm", () => pop.remove(), options.immediate);
  }

  private readPanelProviders(fallback: ProviderSettings): ProviderSettings {
    const next: ProviderSettings = {};
    for (const providerId of Object.keys(fallback)) {
      const fb = fallback[providerId]; if (!fb) continue;
      const esc = cssEscape(providerId), qVal = (field: string) => this.q<HTMLInputElement>(`[data-panel-provider-field="${esc}.${field}"]`)?.value;
      const rawSelected = this.q<HTMLInputElement>(`[data-panel-provider-model="${esc}"]`)?.value ?? fb.selectedModel;
      const inputs = Array.from(this.qa<HTMLInputElement>(`[data-panel-provider-model-id^="${esc}."]`))
        .sort((a, b) => readModelInputIndex(a) - readModelInputIndex(b));
      const fbModels = panelVisibleModels(fb), srcList = inputs.length ? inputs.map((el, i) => ({ id: el.value.trim(), fb: fbModels[i] })) : fbModels.map((m) => ({ id: m.id.trim(), fb: m }));
      const models = srcList.map(({ id, fb: fbModel }) => { const src = fbModels.find((m) => m.id === id) ?? fbModel; return { id, label: id || src?.label || "", enabled: true, ...(src?.thinkingLevels ? { thinkingLevels: src.thinkingLevels } : {}) }; });
      const selectable = models.filter((m) => m.id);
      next[providerId] = { name: qVal("name")?.trim() || fb.name || providerId, apiKey: qVal("apiKey") ?? fb.apiKey, baseUrl: qVal("baseUrl") ?? fb.baseUrl, selectedModel: selectable.some((m) => m.id === rawSelected) ? rawSelected : selectable[0]?.id ?? "", models };
    }
    return next;
  }
}

function renderModelOptionHtml(value: string, label: string, aria: string, selected: boolean, index: number): string {
  return `<button class="liquid-option${selected ? " active" : ""}" style="--opt-i: ${index};" data-action="model-option" data-value="${escapeAttribute(value)}" aria-label="${escapeAttribute(aria)}" type="button" role="option" ${selected ? 'aria-selected="true"' : ""}><span class="liquid-option-label">${escapeHtml(label)}</span>${renderActiveIndicator(selected)}</button>`;
}

function findDirectStreamChild(parent: HTMLElement, attr: string, value: string): HTMLElement | undefined {
  for (let i = 0; i < parent.children.length; i += 1) { const c = parent.children[i]; if (c instanceof HTMLElement && c.getAttribute(attr) === value) return c; }
  return undefined;
}

function trimStreamTail(parent: HTMLElement, count: number, attr: string): void {
  for (let i = parent.children.length - 1; i >= count; i -= 1) {
    const c = parent.children[i] as HTMLElement | undefined;
    const val = c?.getAttribute(attr);
    if (val !== null && val !== undefined && (attr === "data-stream-point" || Number(val) >= count)) c?.remove();
  }
}

function formatChunkProgressText(p: SummaryStreamChunkProgress): string { return p.completed >= p.total ? `已完成 ${p.total}/${p.total} 段提炼，正在整合摘要…` : `正在分段提炼（${p.completed}/${p.total}）…`; }
function renderPageMetaRow(authorName: string | undefined): string { return authorName ? `<span class="page-meta-row"><span class="page-author">${escapeHtml(authorName)}</span></span>` : ""; }
function renderStatusIcon(state: ProbeState | undefined): string { return renderKubaiIcon(state === "success" ? "check" : state === "failure" ? "x" : "rotate-cw"); }
function isSameSummarySource(a: SourcePayload, b: SourcePayload): boolean { return a.url === b.url && a.title === b.title && a.sourceKind === b.sourceKind && a.text === b.text && (a.summaryHint ? JSON.stringify(a.summaryHint) : "") === (b.summaryHint ? JSON.stringify(b.summaryHint) : ""); }
function shouldRevalidateBilibiliFallbackCache(cache: PageCache | undefined): boolean { if (!cache?.summary || cache.source.sourceKind !== "fallback") return false; const c = classifySourcePage(cache.source.url); return c.platform === "bilibili" && c.transcriptCandidate; }
function readModelInputIndex(input: HTMLInputElement): number { const v = input.getAttribute("data-panel-provider-model-id") ?? "", i = Number(v.slice(v.lastIndexOf(".") + 1)); return Number.isFinite(i) ? i : 0; }
function isPanelBootstrapResponse(value: unknown): value is { settings: Settings; providers: ProviderSettings; panelState?: PanelState; cache?: PageCache } { if (!value || typeof value !== "object") return false; const c = value as Record<string, unknown>; return Boolean(c.settings && typeof c.settings === "object" && c.providers && typeof c.providers === "object"); }
