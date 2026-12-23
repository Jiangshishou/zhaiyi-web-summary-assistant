import { escapeAttribute, escapeHtml } from "./htmlEscape";
import { setTrustedInnerHTML } from "./trustedHtml";
import { listProviderModels, saveProviders, saveSettings } from "./runtimeClient";
import { clearMotionAttribute, cssEscape, prefersReducedMotion } from "./panelDom";
import { renderKubaiIcon } from "./panelIcons";
import { renderSettingsSelect } from "./panelFormControls";
import { formatModelDisplayLabels } from "./modelLabelEllipsis";
import { syncOverflowAttributes, syncScrollFadeAttributes } from "./panelInteractions";
import { attachOverlayDismissOnExternalScroll, computeFloatingMenuLayout, type OverlaySide } from "./overlayPosition";
import {
  addFetchedProviderModelDraft, addProviderModelDraft, deleteProviderModelDraft, panelVisibleModels,
  providerModelListHeight, sanitizePanelProviders, settingsWithValidDefaultProvider, type ProviderDraftEdit
} from "./providerSettingsEditor";
import type { ModelInfo, ProviderId, ProviderSettings, Settings } from "../shared/types";

const ROW_H = 34, ROW_GAP = 6, BLOCK_PAD = 14, MAX_ROWS = 5, SEARCH_THRESHOLD = 8, SEARCH_BAR_H = 38;
const EXIT_MS = 120, FLIP_MS = 180, ROW_ENTER_MS = 150;
const ADD_BTN_SEL = ".provider-model-candidate:not([hidden]) [data-action='add-fetched-provider-model']";
const FETCH_ICON_STACK = `<span class="provider-fetch-icon-stack" aria-hidden="true"><span class="provider-fetch-icon search">${renderKubaiIcon("search")}</span><span class="provider-fetch-icon check">${renderKubaiIcon("check")}</span><span class="provider-fetch-icon failure">${renderKubaiIcon("x")}</span></span>`;

type FetchStatus = "loading" | "success" | "failure";
interface CandidatesState { providerId: string; models: ModelInfo[]; }
interface CandidateMenuState { top: number; bottom?: number; right: number; width: number; height?: number; maxHeight?: number; side?: OverlaySide; }
type CandidateFocusSnapshot = { kind: "search"; selectionStart: number | null; selectionEnd: number | null } | { kind: "option"; modelId?: string; index: number } | { kind: "container" };
interface ProviderModelMenuOptions {
  root: ShadowRoot; getProviders: () => ProviderSettings | undefined; setProviders: (p: ProviderSettings) => void;
  getSettings: () => Settings | undefined; setSettings: (s: Settings) => void;
  readPanelProviders: (fallback: ProviderSettings) => ProviderSettings; renderSettingsInPlace: (scrollTop?: number) => void;
  isPanelOpen?: () => boolean; draftEdits: ProviderDraftEdit;
}

const parseTpl = (html: string): HTMLTemplateElement => { const t = document.createElement("template"); setTrustedInnerHTML(t, html); return t; };
const syncEmptyHint = (host: HTMLElement, next: HTMLElement | null, updateText: boolean): void => {
  const cur = host.querySelector<HTMLElement>(".provider-empty-hint");
  if (!next) { cur?.remove(); return; }
  if (cur) { if (updateText) cur.textContent = next.textContent ?? ""; } else host.append(next);
};

export class ProviderModelMenuController {
  private readonly opts: ProviderModelMenuOptions;
  private fetchState?: { providerId: string; status: FetchStatus };
  private fetchTimer?: number;
  private fetchGen = 0;
  private candidatesState?: CandidatesState;
  private pickerOpenProviderIdState?: string;
  private menuState?: CandidateMenuState;
  private searchQuery = "";
  private closeTimer?: number;
  private detachExternalScroll?: () => void;
  private readonly boundCandidatesEls = new WeakSet<HTMLElement>();
  private activeCandidateIndex = -1;
  private lastTrigger?: HTMLElement;

  constructor(options: ProviderModelMenuOptions) { this.opts = options; }

  get candidates(): CandidatesState | undefined { return this.candidatesState; }
  set candidates(v: CandidatesState | undefined) { this.candidatesState = v; }
  get pickerOpenProviderId(): string | undefined { return this.pickerOpenProviderIdState; }
  set pickerOpenProviderId(v: string | undefined) {
    this.pickerOpenProviderIdState = v;
    if (!v) { this.searchQuery = ""; this.activeCandidateIndex = -1; this.clearCloseTimer(); this.detachListeners(); }
  }
  get menu(): CandidateMenuState | undefined { return this.menuState; }
  set menu(v: CandidateMenuState | undefined) { this.menuState = v; }

  renderModelRow(providerId: ProviderId, model: ModelInfo, index: number): string {
    const key = model.id.trim() || `blank-${index}`;
    return `<div class="provider-model-row" data-provider-model-row-key="${escapeAttribute(key)}"><span class="model-name-label">模型名称</span><input data-panel-provider-model-id="${escapeAttribute(providerId)}.${index}" value="${escapeAttribute(model.id)}" placeholder="模型名称" /><button class="icon-mini danger" data-action="delete-provider-model" data-provider="${escapeAttribute(providerId)}" data-index="${index}" type="button" aria-label="删除模型">${renderKubaiIcon("trash")}</button></div>`;
  }

  renderModelListContent(providerId: ProviderId, visibleModels: ModelInfo[]): string {
    return visibleModels.length ? visibleModels.map((m, i) => this.renderModelRow(providerId, m, i)).join("")
      : `<div class="provider-empty-hint provider-model-empty-row"><span>还没有可用模型</span><button class="provider-empty-action" data-action="add-provider-model" data-provider="${escapeAttribute(providerId)}" type="button">添加模型</button></div>`;
  }

  renderFetchButton(providerId: ProviderId): string {
    const status = this.fetchState?.providerId === providerId ? this.fetchState.status : undefined;
    return `<button class="icon-mini${status ? ` ${status}` : ""}" data-action="fetch-provider-models" data-provider="${escapeAttribute(providerId)}" type="button" aria-label="刷新模型列表">${FETCH_ICON_STACK}</button>`;
  }

  renderCandidates(): string {
    const pid = this.pickerOpenProviderIdState;
    if (!pid || this.candidatesState?.providerId !== pid || !this.menuState) return "";
    const { models } = this.candidatesState, hasSearch = models.length > SEARCH_THRESHOLD;
    const query = hasSearch ? this.searchQuery.trim().toLowerCase() : "", cfg = this.configuredModelIds(pid);
    const displayLabels = formatModelDisplayLabels(models.map((m) => m.label || m.id));
    let unadded = 0, visible = 0;
    const rowsHtml = models.map((model) => {
      const isCfg = cfg.has(model.id), raw = model.label || model.id;
      if (model.id && !isCfg) unadded++;
      const hidden = isCfg || (Boolean(query) && !model.id.toLowerCase().includes(query) && !raw.toLowerCase().includes(query));
      if (!hidden) visible++;
      return `<div class="provider-model-candidate" role="listitem" data-provider-model-candidate="${escapeAttribute(model.id)}" aria-label="${escapeAttribute(raw)}"${hidden ? " hidden" : ""}><span>${escapeHtml(displayLabels.get(raw) ?? raw)}</span><button class="icon-mini" data-action="add-fetched-provider-model" data-provider="${escapeAttribute(pid)}" data-model-id="${escapeAttribute(model.id)}" type="button" aria-label="添加 ${escapeAttribute(raw)}">${renderKubaiIcon("plus")}</button></div>`;
    }).join("");
    const emptyHint = !models.length ? "暂未获取到可用模型" : !unadded ? "可用模型均已添加" : !visible ? "未找到匹配的模型" : "";
    const emptyHtml = emptyHint ? `<div class="provider-empty-hint">${escapeHtml(emptyHint)}</div>` : "";
    const m = this.menuState;
    const style = [
      m.side === "up" && m.bottom !== undefined ? `bottom: ${m.bottom}px` : `top: ${m.top}px`,
      `right: ${m.right}px`, `width: ${m.width}px`,
      !hasSearch && m.height && !emptyHint ? `height: ${m.height}px` : "", m.maxHeight ? `max-height: ${m.maxHeight}px` : ""
    ].filter(Boolean).join("; ") + ";";
    const cls = ["provider-model-candidates", hasSearch ? "has-search" : "", m.side === "up" ? "flip-up" : ""].filter(Boolean).join(" ");
    return hasSearch
      ? `<div class="${cls}" tabindex="-1" style="${escapeAttribute(style)}"><div class="provider-model-search-wrap">${renderKubaiIcon("search", { motion: false })}<input class="provider-model-search" type="search" value="${escapeAttribute(this.searchQuery)}" placeholder="搜索模型…" aria-label="搜索模型" /></div><div class="provider-model-candidates-scroll" role="list">${rowsHtml}${emptyHtml}</div></div>`
      : `<div class="${cls}" role="list" tabindex="-1" style="${escapeAttribute(style)}">${rowsHtml}${emptyHtml}</div>`;
  }

  addModel(providerId: string): void {
    const inputs = Array.from(this.opts.root.querySelectorAll<HTMLInputElement>(`[data-panel-provider-model-id^="${cssEscape(providerId)}."]`));
    const blank = inputs.find((i) => i.value.trim() === "");
    if (blank) {
      inputs.forEach((i) => i.removeAttribute("data-needs-value"));
      blank.setAttribute("data-needs-value", "true"); blank.focus({ preventScroll: true }); blank.select();
      return;
    }
    this.opts.draftEdits.commit(providerId, (draft) => addProviderModelDraft(draft, providerId), () => {
      this.menuState = undefined; this.pickerOpenProviderIdState = undefined; this.detachListeners(); this.opts.renderSettingsInPlace();
    });
  }

  deleteModel(providerId: string, index: number): void {
    if (Number.isInteger(index)) this.opts.draftEdits.commit(providerId, (d) => deleteProviderModelDraft(d, providerId, index), () => this.refreshControls(providerId));
  }

  openMenu(trigger: HTMLElement): void {
    const panel = this.opts.root.querySelector<HTMLElement>(".panel");
    if (!panel) { this.menuState = undefined; return; }
    this.lastTrigger = trigger;
    const pr = panel.getBoundingClientRect(), tr = trigger.getBoundingClientRect();
    const configRect = trigger.closest<HTMLElement>(".provider-model-config")?.getBoundingClientRect();
    const useConfigGrid = Boolean(pr.width > 0 && configRect && configRect.width > 0);
    const width = useConfigGrid
      ? Math.max(190, Math.round(configRect!.width - 28))
      : Math.min(260, Math.max(190, (pr.width || 390) - 40));
    const top = Math.round(tr.bottom - pr.top + 8);
    const right = useConfigGrid
      ? Math.max(12, Math.round(pr.right - configRect!.right + 14))
      : Math.max(16, Math.round(pr.right - tr.right));
    if (pr.width > 0 && pr.height > 0) {
      const inset = 8, pid = this.pickerOpenProviderIdState;
      const hasSearch = Boolean(pid && this.candidatesState?.providerId === pid && this.candidatesState.models.length > SEARCH_THRESHOLD);
      const rows = Math.min(pid ? Math.max(1, this.visibleCandidateCount(pid)) : MAX_ROWS, MAX_ROWS);
      const layout = computeFloatingMenuLayout(tr, { width, height: BLOCK_PAD + rows * ROW_H + Math.max(0, rows - 1) * ROW_GAP + (hasSearch ? SEARCH_BAR_H : 0) }, {
        left: Math.max(pr.left + inset, inset), right: Math.min(pr.right - inset, Math.max(pr.right - inset, window.innerWidth - inset)),
        top: Math.max(pr.top + inset, inset), bottom: Math.min(pr.bottom - inset, Math.max(pr.bottom - inset, window.innerHeight - inset))
      }, "down");
      this.menuState = { top, right, width, side: layout.side, bottom: layout.side === "up" ? Math.round(pr.bottom - tr.top + 8) : undefined, maxHeight: layout.maxHeight > 0 ? Math.max(110, Math.round(layout.maxHeight)) : undefined };
    } else this.menuState = { top, right, width, side: "down" };
    this.updateCandidateOpenState();
  }

  onFetchClick(trigger: HTMLElement, providerId: string): void {
    if (this.pickerOpenProviderIdState === providerId && this.candidatesState?.providerId === providerId && !this.closeTimer) {
      this.closeCandidates({ restoreFocus: false }); return;
    }
    this.clearCloseTimer(); this.searchQuery = ""; this.activeCandidateIndex = -1;
    this.openMenu(trigger); void this.fetch(providerId);
  }

  async fetch(providerId: string): Promise<void> {
    const gen = ++this.fetchGen, settings = this.opts.getSettings(), providers = this.opts.getProviders();
    if (!settings || !providers?.[providerId]) return;
    const nextProviders = this.opts.readPanelProviders(sanitizePanelProviders(providers));
    const nextSettings = settingsWithValidDefaultProvider(settings, nextProviders);
    this.opts.setProviders(nextProviders); this.opts.setSettings(nextSettings);
    this.candidatesState = undefined; this.pickerOpenProviderIdState = providerId; this.searchQuery = ""; this.activeCandidateIndex = -1;
    this.updateCandidateOpenState(); this.setFetchState(providerId, "loading");
    const stale = () => gen !== this.fetchGen || Boolean(this.opts.isPanelOpen && !this.opts.isPanelOpen()) || !this.opts.root.querySelector(".panel-settings");
    try {
      await saveSettings(nextSettings); await saveProviders(nextProviders);
      const response = await listProviderModels(providerId);
      if (stale()) return;
      this.candidatesState = { providerId, models: response.models };
      this.setFetchState(providerId, "success");
    } catch { if (!stale()) this.setFetchState(providerId, "failure"); }
  }

  addFetched(providerId: string, modelId: string): void {
    this.opts.draftEdits.commit(providerId, (draft) => addFetchedProviderModelDraft(draft, providerId, modelId, this.candidatesState), () => {
      this.pickerOpenProviderIdState = providerId; this.updateCandidateOpenState(); this.refreshControls(providerId);
    });
  }

  closeCandidates(options: { immediate?: boolean; restoreFocus?: boolean } = {}): void {
    const restorePid = this.pickerOpenProviderIdState;
    this.clearCloseTimer(); this.detachListeners();
    if (this.fetchTimer !== undefined) { window.clearTimeout(this.fetchTimer); this.fetchTimer = undefined; }
    this.fetchState = undefined; this.pickerOpenProviderIdState = undefined; this.menuState = undefined;
    this.searchQuery = ""; this.activeCandidateIndex = -1; this.updateCandidateOpenState();
    const existing = this.queryCandidates();
    const trigger = this.lastTrigger && this.opts.root.contains(this.lastTrigger) ? this.lastTrigger : restorePid ? this.queryFetchButton(restorePid) : null;
    if (options.restoreFocus && trigger && this.opts.root.contains(trigger)) trigger.focus({ preventScroll: true });
    if (!existing) return;
    if (options.immediate || prefersReducedMotion()) { existing.remove(); return; }
    existing.classList.add("closing");
    this.closeTimer = window.setTimeout(() => { this.closeTimer = undefined; existing.remove(); }, EXIT_MS);
  }

  reposition(): void {
    const pid = this.pickerOpenProviderIdState, trigger = pid ? this.queryFetchButton(pid) : null;
    if (!pid || !trigger) return;
    this.openMenu(trigger); this.lockMenuHeight(pid); this.updateCandidatesInPlace();
  }

  captureCandidateFocus(): CandidateFocusSnapshot | undefined {
    const candidates = this.queryCandidates(), active = this.opts.root.activeElement;
    if (!candidates || !(active instanceof HTMLElement) || !candidates.contains(active)) return undefined;
    if (active instanceof HTMLInputElement && active.classList.contains("provider-model-search")) {
      return { kind: "search", selectionStart: active.selectionStart, selectionEnd: active.selectionEnd };
    }
    const addBtn = active.closest<HTMLElement>("[data-action='add-fetched-provider-model']");
    if (addBtn) {
      const visible = Array.from(candidates.querySelectorAll<HTMLElement>(ADD_BTN_SEL));
      return { kind: "option", modelId: addBtn.dataset.modelId, index: Math.max(0, visible.indexOf(addBtn)) };
    }
    return { kind: "container" };
  }

  syncRenderedCandidates(focusSnapshot?: CandidateFocusSnapshot): void {
    const candidates = this.queryCandidates();
    if (!candidates || candidates.classList.contains("closing") || !this.pickerOpenProviderIdState) { this.detachListeners(); return; }
    this.bindCandidatesInteractions(candidates); this.updateCandidateOpenState(); this.syncCandidateVisuals(candidates);
    if (focusSnapshot) this.restoreCandidateFocus(candidates, focusSnapshot);
  }

  invalidatePendingRequests(): void { this.fetchGen++; this.closeCandidates({ immediate: true, restoreFocus: false }); }
  detachListeners(): void { this.detachExternalScroll?.(); this.detachExternalScroll = undefined; }

  private queryCandidates(): HTMLElement | null { return this.opts.root.querySelector<HTMLElement>(".panel > .provider-model-candidates"); }
  private queryFetchButton(pid: string): HTMLButtonElement | null { return this.opts.root.querySelector<HTMLButtonElement>(`[data-action='fetch-provider-models'][data-provider="${cssEscape(pid)}"]`); }
  private configuredModelIds(pid: string): Set<string> { return new Set((this.opts.getProviders()?.[pid]?.models ?? []).map((m) => m.id).filter(Boolean)); }
  private clearCloseTimer(): void { if (this.closeTimer !== undefined) { window.clearTimeout(this.closeTimer); this.closeTimer = undefined; } }

  private syncCandidateVisuals(candidates: HTMLElement): void {
    syncScrollFadeAttributes(candidates.querySelector<HTMLElement>(".provider-model-candidates-scroll") ?? candidates);
    syncOverflowAttributes(candidates, ".provider-model-candidate > span");
  }

  private restoreCandidateFocus(candidates: HTMLElement, snap: CandidateFocusSnapshot): void {
    if (snap.kind === "search") {
      const input = candidates.querySelector<HTMLInputElement>(".provider-model-search");
      if (input) {
        input.focus({ preventScroll: true });
        if (snap.selectionStart !== null) { try { input.setSelectionRange(snap.selectionStart, snap.selectionEnd ?? snap.selectionStart); } catch { /* ignore */ } }
        return;
      }
    }
    if (snap.kind === "option") {
      const visible = Array.from(candidates.querySelectorAll<HTMLButtonElement>(ADD_BTN_SEL));
      const target = (snap.modelId ? candidates.querySelector<HTMLButtonElement>(`${ADD_BTN_SEL}[data-model-id="${cssEscape(snap.modelId)}"]`) : null) ?? visible[Math.min(snap.index, Math.max(0, visible.length - 1))];
      if (target) {
        this.activeCandidateIndex = Math.max(0, visible.indexOf(target));
        candidates.querySelectorAll<HTMLElement>(".provider-model-candidate.is-focused").forEach((el) => el.classList.remove("is-focused"));
        target.closest<HTMLElement>(".provider-model-candidate")?.classList.add("is-focused");
        target.focus({ preventScroll: true });
        return;
      }
    }
    this.focusCandidates(candidates);
  }

  private visibleCandidateCount(pid: string): number {
    if (this.candidatesState?.providerId !== pid) return 0;
    const cfg = this.configuredModelIds(pid);
    return this.candidatesState.models.filter((m) => m.id && !cfg.has(m.id)).length;
  }

  private setFetchState(providerId: string, status: FetchStatus): void {
    if (this.fetchTimer !== undefined) window.clearTimeout(this.fetchTimer);
    this.fetchState = { providerId, status }; this.updateFetchButton(providerId, status);
    if (status === "success") {
      if (this.lastTrigger?.isConnected) this.openMenu(this.lastTrigger);
      this.lockMenuHeight(providerId); this.updateCandidatesInPlace({ focus: true });
    }
    if (status !== "loading") this.fetchTimer = window.setTimeout(() => { this.fetchState = undefined; this.fetchTimer = undefined; this.updateFetchButton(providerId); }, 1200);
  }

  private updateFetchButton(providerId: string, status?: FetchStatus): void {
    const btn = this.queryFetchButton(providerId);
    if (!btn) return;
    btn.classList.remove("loading", "success", "failure");
    if (status) btn.classList.add(status);
    if (!btn.querySelector(".provider-fetch-icon-stack")) setTrustedInnerHTML(btn, FETCH_ICON_STACK);
  }

  private updateCandidatesInPlace(options: { focus?: boolean } = {}): void {
    const panel = this.opts.root.querySelector<HTMLElement>(".panel");
    if (!panel) return;
    const existing = this.queryCandidates(), html = this.renderCandidates();
    if (!html) { this.detachListeners(); existing?.remove(); this.updateCandidateOpenState(); return; }
    const candidates = parseTpl(html.trim()).content.firstElementChild;
    if (!(candidates instanceof HTMLElement)) return;
    if (existing && !existing.classList.contains("closing") && existing.classList.contains("has-search") === candidates.classList.contains("has-search")) {
      const nextStyle = candidates.getAttribute("style") ?? "";
      if (existing.getAttribute("style") !== nextStyle) existing.setAttribute("style", nextStyle);
      existing.classList.toggle("flip-up", candidates.classList.contains("flip-up"));
      this.updateCandidateRowsInPlace(existing, candidates);
      this.syncCandidateVisuals(existing);
      if (options.focus) this.focusCandidates(existing);
      return;
    }
    if (existing) { if (existing.classList.contains("closing")) this.clearCloseTimer(); existing.remove(); }
    panel.append(candidates); this.bindCandidatesInteractions(candidates); this.updateCandidateOpenState(); this.syncCandidateVisuals(candidates);
    if (options.focus) this.focusCandidates(candidates);
  }

  private focusCandidates(candidates: HTMLElement): void {
    const input = candidates.querySelector<HTMLInputElement>(".provider-model-search");
    if (input) { input.focus({ preventScroll: true }); return; }
    const firstBtn = candidates.querySelector<HTMLButtonElement>(ADD_BTN_SEL);
    if (firstBtn) {
      firstBtn.closest<HTMLElement>(".provider-model-candidate")?.classList.add("is-focused");
      this.activeCandidateIndex = 0; firstBtn.focus({ preventScroll: true }); return;
    }
    candidates.focus({ preventScroll: true });
  }

  private bindCandidatesInteractions(candidates: HTMLElement): void {
    this.detachListeners();
    this.detachExternalScroll = attachOverlayDismissOnExternalScroll(this.opts.root, candidates, () => {
      if (this.opts.root.contains(candidates) && !candidates.classList.contains("closing")) this.closeCandidates({ restoreFocus: false });
    });
    if (this.boundCandidatesEls.has(candidates)) return;
    this.boundCandidatesEls.add(candidates);
    const scrollHost = candidates.querySelector<HTMLElement>(".provider-model-candidates-scroll") ?? candidates;
    scrollHost.addEventListener("scroll", () => syncScrollFadeAttributes(scrollHost), { passive: true });
    const searchInput = candidates.querySelector<HTMLInputElement>(".provider-model-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => { this.searchQuery = searchInput.value; this.activeCandidateIndex = -1; this.updateCandidatesInPlace(); });
      searchInput.addEventListener("keydown", (e) => this.handleCandidatesKeydown(e, candidates));
    }
    candidates.addEventListener("keydown", (e) => { if (e.target !== searchInput) this.handleCandidatesKeydown(e, candidates); });
  }

  private handleCandidatesKeydown(event: KeyboardEvent, candidates: HTMLElement): void {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); this.closeCandidates({ restoreFocus: true }); return; }
    const rows = Array.from(candidates.querySelectorAll<HTMLElement>(".provider-model-candidate:not([hidden])"));
    if (!rows.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const d = event.key === "ArrowDown" ? 1 : -1;
      this.activeCandidateIndex = this.activeCandidateIndex < 0 ? (d > 0 ? 0 : rows.length - 1) : (this.activeCandidateIndex + d + rows.length) % rows.length;
      rows.forEach((r, i) => r.classList.toggle("is-focused", i === this.activeCandidateIndex));
      rows[this.activeCandidateIndex]?.scrollIntoView?.({ block: "nearest" });
      return;
    }
    if (event.key === "Enter" && this.activeCandidateIndex >= 0) {
      const btn = rows[this.activeCandidateIndex]?.querySelector<HTMLButtonElement>("[data-action='add-fetched-provider-model']");
      if (btn?.dataset.provider && btn.dataset.modelId) { event.preventDefault(); this.addFetched(btn.dataset.provider, btn.dataset.modelId); }
    }
  }

  private updateCandidateOpenState(): void {
    this.opts.root.querySelectorAll<HTMLElement>("[data-custom-provider]").forEach((g) => {
      g.toggleAttribute("data-provider-model-candidates-open", Boolean(this.pickerOpenProviderIdState && g.dataset.customProvider === this.pickerOpenProviderIdState));
    });
  }

  private lockMenuHeight(pid: string): void {
    if (!this.menuState || this.candidatesState?.providerId !== pid) return;
    const count = this.candidatesState.models.length > SEARCH_THRESHOLD ? 0 : this.visibleCandidateCount(pid);
    const rows = Math.min(count, MAX_ROWS);
    this.menuState = { ...this.menuState, height: count > 0 ? BLOCK_PAD + rows * ROW_H + Math.max(0, rows - 1) * ROW_GAP : undefined };
  }

  private updateCandidateRowsInPlace(existing: HTMLElement, next: HTMLElement): void {
    const curList = existing.querySelector<HTMLElement>(".provider-model-candidates-scroll") ?? existing;
    const nextList = next.querySelector<HTMLElement>(".provider-model-candidates-scroll") ?? next;
    const nextRows = Array.from(nextList.querySelectorAll<HTMLElement>("[data-provider-model-candidate]"));
    const nextIds = new Set(nextRows.map((r) => r.dataset.providerModelCandidate).filter(Boolean));
    for (const cur of Array.from(curList.querySelectorAll<HTMLElement>("[data-provider-model-candidate]"))) {
      if (!cur.dataset.providerModelCandidate || !nextIds.has(cur.dataset.providerModelCandidate)) cur.remove();
    }
    for (const nextRow of nextRows) {
      const id = nextRow.dataset.providerModelCandidate;
      if (!id) continue;
      const cur = curList.querySelector<HTMLElement>(`[data-provider-model-candidate="${cssEscape(id)}"]`);
      if (!cur) { curList.append(nextRow); continue; }
      cur.toggleAttribute("hidden", nextRow.hasAttribute("hidden")); cur.classList.remove("is-focused");
      const curSpan = cur.querySelector("span"), nextSpan = nextRow.querySelector("span");
      if (curSpan && nextSpan) curSpan.textContent = nextSpan.textContent ?? "";
      const curBtn = cur.querySelector<HTMLButtonElement>("[data-action='add-fetched-provider-model']"), nextBtn = nextRow.querySelector<HTMLButtonElement>("[data-action='add-fetched-provider-model']");
      if (curBtn && nextBtn) { curBtn.setAttribute("aria-label", nextBtn.getAttribute("aria-label") ?? ""); curBtn.dataset.provider = nextBtn.dataset.provider ?? ""; curBtn.dataset.modelId = nextBtn.dataset.modelId ?? ""; }
    }
    syncEmptyHint(curList, nextList.querySelector<HTMLElement>(".provider-empty-hint"), true);
  }

  private refreshControls(pid: string): void {
    this.updateModelListInPlace(pid); this.updateDefaultModelControlInPlace(pid); this.lockMenuHeight(pid); this.updateCandidatesInPlace();
  }

  private updateModelListInPlace(providerId: string): void {
    const provider = this.opts.getProviders()?.[providerId];
    const list = this.opts.root.querySelector<HTMLElement>(`[data-custom-provider="${cssEscape(providerId)}"] .provider-model-list`);
    if (!provider || !list) return;
    const visibleModels = panelVisibleModels(provider);
    list.style.setProperty("--provider-model-list-height", `${visibleModels.length > 0 ? providerModelListHeight(visibleModels.length) : 38}px`);
    const prevTops = new Map<HTMLElement, number>();
    if (!prefersReducedMotion()) list.querySelectorAll<HTMLElement>("[data-provider-model-row-key]").forEach((r) => prevTops.set(r, r.getBoundingClientRect().top));
    const tpl = parseTpl(this.renderModelListContent(providerId, visibleModels));
    const nextRows = Array.from(tpl.content.querySelectorAll<HTMLElement>("[data-provider-model-row-key]"));
    const nextKeys = new Set(nextRows.map((r) => r.dataset.providerModelRowKey).filter(Boolean));
    for (const cur of Array.from(list.querySelectorAll<HTMLElement>("[data-provider-model-row-key]"))) {
      if (!cur.dataset.providerModelRowKey || !nextKeys.has(cur.dataset.providerModelRowKey)) cur.remove();
    }
    syncEmptyHint(list, tpl.content.querySelector<HTMLElement>(".provider-empty-hint"), false);
    nextRows.forEach((nextRow, index) => {
      const key = nextRow.dataset.providerModelRowKey;
      if (!key) return;
      const cur = list.querySelector<HTMLElement>(`[data-provider-model-row-key="${cssEscape(key)}"]`);
      if (!cur) { nextRow.setAttribute("data-entering", "true"); list.insertBefore(nextRow, list.children[index] ?? null); clearMotionAttribute(nextRow, "data-entering", ROW_ENTER_MS); return; }
      if (cur.innerHTML !== nextRow.innerHTML) setTrustedInnerHTML(cur, nextRow.innerHTML);
      if (list.children[index] !== cur) list.insertBefore(cur, list.children[index] ?? null);
    });
    if (!prefersReducedMotion() && prevTops.size > 0) {
      prevTops.forEach((oldTop, row) => {
        if (!row.isConnected || typeof row.animate !== "function") return;
        const dy = oldTop - row.getBoundingClientRect().top;
        if (Math.abs(dy) > 0.5) row.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], { duration: FLIP_MS, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      });
    }
  }

  private updateDefaultModelControlInPlace(providerId: string): void {
    const provider = this.opts.getProviders()?.[providerId];
    const row = provider ? this.opts.root.querySelector<HTMLElement>(`[data-panel-provider-model="${cssEscape(providerId)}"]`)?.closest(".settings-row") : null;
    if (!provider || !(row instanceof HTMLElement)) return;
    const models = panelVisibleModels(provider).filter((m) => m.id.trim());
    const labels = formatModelDisplayLabels(models.map((m) => m.label || m.id));
    const control = models.length
      ? renderSettingsSelect(`providerModel:${providerId}`, provider.selectedModel, models.map((m) => { const raw = m.label || m.id; return { value: m.id, label: labels.get(raw) ?? raw }; }), `data-panel-provider-model="${escapeAttribute(providerId)}"`, "settings-provider-control")
      : `<input class="settings-provider-control" data-panel-provider-model="${escapeAttribute(providerId)}" value="${escapeAttribute(provider.selectedModel)}" placeholder="添加模型后可选择" />`;
    setTrustedInnerHTML(row, `<span>默认模型</span>${control}`);
  }
}
