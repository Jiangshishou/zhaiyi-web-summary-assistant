import { attachOverlayDismissOnExternalScroll, computeFloatingMenuLayout, computeIconTooltipShiftX, type OverlayRect } from "./overlayPosition";

const externalScrollCleanups = new WeakMap<HTMLElement, () => void>();
const rootScrollCleanups = new WeakMap<ShadowRoot, Set<() => void>>();
const boundTooltipGroups = new WeakSet<HTMLElement>();
const boundScrollFadeHosts = new WeakSet<HTMLElement>();

function setTrueAttr(el: HTMLElement, name: string, on: boolean): void {
  if (on) el.setAttribute(name, "true"); else el.removeAttribute(name);
}

export function syncScrollFadeAttributes(scrollEl: HTMLElement): void {
  setTrueAttr(scrollEl, "data-more-above", scrollEl.scrollTop > 1);
  setTrueAttr(scrollEl, "data-more-below", scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 1);
}

export function syncOverflowAttributes(container: ParentNode, selector: string): void {
  container.querySelectorAll<HTMLElement>(selector).forEach((el) => setTrueAttr(el, "data-overflow", el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1));
}

export function detachFloatingMenuListeners(overlayOwner: HTMLElement): void {
  const cleanup = externalScrollCleanups.get(overlayOwner);
  if (!cleanup) return;
  externalScrollCleanups.delete(overlayOwner);
  cleanup();
}

export function detachAllFloatingMenuListeners(root: ShadowRoot): void {
  const cleanups = rootScrollCleanups.get(root);
  if (!cleanups) return;
  const list = Array.from(cleanups);
  cleanups.clear();
  for (const cleanup of list) cleanup();
}

export function positionFloatingDetailsMenu(
  details: HTMLDetailsElement, root: ShadowRoot, onDismiss: (target: HTMLDetailsElement) => void,
  getExtraInsideElements?: () => Iterable<HTMLElement | null | undefined>
): void {
  if (!root.contains(details) || !details.open || details.classList.contains("closing")) { detachFloatingMenuListeners(details); return; }
  const summary = details.querySelector<HTMLElement>("summary"), menu = details.querySelector<HTMLElement>(".liquid-menu");
  if (!summary || !menu) return;
  const isSelect = details.classList.contains("settings-select");
  const isThinkingMenu = details.classList.contains("thinking-menu");
  const isModelMenu = !isSelect && !isThinkingMenu;
  const tr = summary.getBoundingClientRect(), pr = root.querySelector<HTMLElement>(".panel")?.getBoundingClientRect();
  if ((pr && pr.width > 0 && pr.height > 0) || tr.width > 0 || tr.height > 0) {
    const inset = 8;
    const vp: OverlayRect = { left: inset, right: Math.max(inset, window.innerWidth - inset), top: inset, bottom: Math.max(inset, window.innerHeight - inset) };
    const hasPanelRect = Boolean(pr && pr.width > 0 && pr.height > 0);
    const boundary: OverlayRect = isSelect && hasPanelRect
      ? { left: Math.max(vp.left, pr!.left + inset), right: Math.min(vp.right, pr!.right - inset), top: Math.max(vp.top, pr!.top + inset), bottom: Math.min(vp.bottom, pr!.bottom - inset) }
      : isThinkingMenu && hasPanelRect
        ? { left: Math.max(vp.left, pr!.left + 12), right: Math.min(vp.right, pr!.right - 12), top: vp.top, bottom: vp.bottom }
        : vp;
    if (isModelMenu) {
      const panelMaxWidth = pr && pr.width > 0 ? Math.max(136, Math.round(pr.right - 12 - tr.left)) : 0;
      const thinkingSlot = details.closest<HTMLElement>(".topbar")?.querySelector<HTMLElement>(".thinking-slot");
      const thinkingCtrl = thinkingSlot?.querySelector<HTMLElement>(".thinking-toggle, .thinking-menu") ?? thinkingSlot;
      const thinkingRect = thinkingCtrl?.getBoundingClientRect();
      if (thinkingRect && thinkingRect.width > 0 && thinkingRect.right > tr.right) {
        const groupSpan = Math.round(thinkingRect.right - tr.left);
        const alignedMinWidth = panelMaxWidth > 0 ? Math.min(groupSpan, panelMaxWidth) : groupSpan;
        menu.style.minWidth = alignedMinWidth > 0 ? `${alignedMinWidth}px` : "";
      } else if (panelMaxWidth > 0 && panelMaxWidth < 216) {
        menu.style.minWidth = `${panelMaxWidth}px`;
      } else {
        menu.style.minWidth = "";
      }
      menu.style.maxWidth = panelMaxWidth > 0 ? `${panelMaxWidth}px` : "";
    } else if (isThinkingMenu) {
      const panelSafeWidth = pr && pr.width > 0 ? Math.max(112, Math.round(pr.width - 24)) : 0;
      const actionsRect = details.closest<HTMLElement>(".topbar")?.querySelector<HTMLElement>(".top-actions")?.getBoundingClientRect();
      const slotSpan = actionsRect && actionsRect.width > 0 && actionsRect.left > tr.left ? Math.round(actionsRect.left - 8 - tr.left) : 0;
      if (slotSpan >= 120 && slotSpan <= 196) {
        const alignedMinWidth = panelSafeWidth > 0 ? Math.min(slotSpan, panelSafeWidth) : slotSpan;
        menu.style.minWidth = `${alignedMinWidth}px`;
      } else if (panelSafeWidth > 0 && panelSafeWidth < 136) {
        menu.style.minWidth = `${panelSafeWidth}px`;
      } else {
        menu.style.minWidth = "";
      }
      menu.style.maxWidth = panelSafeWidth > 0 ? `${Math.min(240, panelSafeWidth)}px` : "";
    }
    const cap = isSelect ? 220 : 420;
    const styledMinWidth = !isSelect ? (parseFloat(menu.style.minWidth) || 0) : 0;
    const fallbackWidth = isSelect ? tr.width : isThinkingMenu ? 136 : 216;
    const menuWidth = Math.max(menu.offsetWidth || 0, styledMinWidth) || fallbackWidth;
    const menuStyle = typeof getComputedStyle === "function" ? getComputedStyle(menu) : null;
    const borderY = menuStyle?.boxSizing === "border-box" ? Math.ceil((parseFloat(menuStyle.borderTopWidth) || 0) + (parseFloat(menuStyle.borderBottomWidth) || 0)) : 0;
    const layout = computeFloatingMenuLayout(tr, { width: menuWidth, height: Math.min((menu.scrollHeight || 200) + borderY, cap) }, boundary, "down");
    if (isSelect) {
      details.classList.toggle("settings-select-up", layout.side === "up");
    } else {
      details.classList.toggle("menu-flip-up", layout.side === "up");
      const dr = details.getBoundingClientRect();
      const anchorDelta = (dr.width > 0 || dr.left !== 0) ? tr.left - dr.left : 0;
      const targetLeft = anchorDelta + layout.offsetX;
      menu.style.left = Math.abs(targetLeft) > 0.5 ? `${Math.round(targetLeft)}px` : "";
      menu.style.transformOrigin = layout.transformOrigin;
    }
    const clampedMaxHeight = Math.min(cap, Math.floor(layout.maxHeight));
    menu.style.maxHeight = clampedMaxHeight > 0 ? `${clampedMaxHeight}px` : "";
  }
  if (!boundScrollFadeHosts.has(menu)) { boundScrollFadeHosts.add(menu); menu.addEventListener("scroll", () => syncScrollFadeAttributes(menu), { passive: true }); }
  syncScrollFadeAttributes(menu);
  syncOverflowAttributes(menu, ".liquid-option-label");
  detachFloatingMenuListeners(details);
  const insideGetter = getExtraInsideElements ?? (details.classList.contains("model-menu-cascade") ? () => [root.querySelector<HTMLElement>(".panel > .cascade-submenu")] : undefined);
  let rootSet = rootScrollCleanups.get(root);
  if (!rootSet) { rootSet = new Set(); rootScrollCleanups.set(root, rootSet); }
  const rawCleanup = attachOverlayDismissOnExternalScroll(root, menu, () => {
    detachFloatingMenuListeners(details);
    if (root.contains(details) && details.open && !details.classList.contains("closing")) onDismiss(details);
  }, insideGetter);
  const wrapped = (): void => { rootSet?.delete(wrapped); if (externalScrollCleanups.get(details) === wrapped) externalScrollCleanups.delete(details); rawCleanup(); };
  rootSet.add(wrapped);
  externalScrollCleanups.set(details, wrapped);
}

export function handleDetailsMenuKeydown(
  event: KeyboardEvent, details: HTMLDetailsElement,
  options: { onClose: (d: HTMLDetailsElement) => void; onOpen?: (d: HTMLDetailsElement) => void; onExpandCascade?: (o: HTMLElement) => boolean; onCollapseCascade?: () => boolean }
): boolean {
  const summary = details.querySelector<HTMLElement>("summary");
  const isSummary = Boolean(summary && (event.target === summary || summary.contains(event.target as Node)));
  const getItems = () => Array.from(details.querySelectorAll<HTMLButtonElement>(".liquid-menu .liquid-option:not(:disabled)"));
  const focusOpt = (items: HTMLButtonElement[], target?: HTMLButtonElement) => {
    items.forEach((item) => item.classList.toggle("is-focused", item === target));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  };
  if (!details.open) {
    if (!isSummary || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return false;
    event.preventDefault(); details.open = true; options.onOpen?.(details);
    const items = getItems();
    focusOpt(items, event.key === "ArrowUp" ? items[items.length - 1] : items[0]);
    return true;
  }
  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); options.onClose(details); summary?.focus({ preventScroll: true }); return true; }
  const items = getItems();
  if (!items.length) return false;
  const root = details.getRootNode();
  const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
  const idx = items.findIndex((i) => i === active || i === event.target);
  if (event.key === "ArrowRight" && idx >= 0 && options.onExpandCascade?.(items[idx])) { event.preventDefault(); return true; }
  if (event.key === "ArrowLeft" && options.onCollapseCascade?.()) { event.preventDefault(); return true; }
  if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : idx < 0 ? (event.key === "ArrowDown" ? 0 : items.length - 1) : (idx + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    focusOpt(items, items[next]);
    return true;
  }
  if ((event.key === "Enter" || event.key === " ") && idx >= 0) { event.preventDefault(); items[idx]?.click(); return true; }
  return false;
}

export function bindIconTooltipGroup(group: HTMLElement, panel: HTMLElement): void {
  if (boundTooltipGroups.has(group)) return;
  boundTooltipGroups.add(group);
  const timers: Record<"warmup" | "cooldown" | "touch" | "touchHide", number | undefined> = { warmup: undefined, cooldown: undefined, touch: undefined, touchHide: undefined };
  let touchTarget: HTMLElement | undefined, touchX = 0, touchY = 0, touchShown = false;
  const clearT = (k: keyof typeof timers) => { if (timers[k] !== undefined) { window.clearTimeout(timers[k]); timers[k] = undefined; } };
  const clearTouch = (hide = false) => { clearT("touch"); if (hide) { clearT("touchHide"); touchTarget?.classList.remove("touch-tooltip-open"); } };
  const findBtn = (t: EventTarget | null) => { const b = t instanceof Element ? t.closest<HTMLElement>(".icon-button, .dock-action") : null; return b && group.contains(b) ? b : null; };
  const updateShiftX = (btn: HTMLElement) => {
    const label = btn.getAttribute("aria-label")?.trim();
    if (!label) return;
    const pr = panel.getBoundingClientRect(), tr = btn.getBoundingClientRect();
    if (pr.width <= 0 || tr.width <= 0) return;
    let w = 18;
    for (const ch of label) w += ch.charCodeAt(0) > 127 ? 12 : 7;
    btn.style.setProperty("--tooltip-shift-x", `${Math.round(computeIconTooltipShiftX(tr, Math.min(160, Math.max(36, Math.ceil(w))), pr, 8))}px`);
  };
  group.addEventListener("pointerover", (e) => {
    if ((e as PointerEvent).pointerType === "touch") return;
    const btn = findBtn(e.target);
    if (!btn) return;
    clearT("cooldown"); updateShiftX(btn);
    if (!group.classList.contains("tooltip-group-warm")) { clearT("warmup"); timers.warmup = window.setTimeout(() => { timers.warmup = undefined; group.classList.add("tooltip-group-warm"); }, 260); }
  });
  group.addEventListener("pointerout", (e) => {
    const btn = findBtn(e.target), next = findBtn((e as PointerEvent).relatedTarget);
    if (btn && btn !== next) btn.classList.remove("tooltip-suppressed");
    if (!next) { clearT("warmup"); clearT("cooldown"); timers.cooldown = window.setTimeout(() => { timers.cooldown = undefined; group.classList.remove("tooltip-group-warm"); }, 400); }
  });
  group.addEventListener("focusin", (e) => { const btn = findBtn(e.target); if (btn) updateShiftX(btn); });
  group.addEventListener("focusout", (e) => { findBtn(e.target)?.classList.remove("tooltip-suppressed"); });
  group.addEventListener("click", (e) => {
    const btn = findBtn(e.target);
    if (!btn) return;
    if (touchShown && btn === touchTarget) { touchShown = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
    btn.classList.add("tooltip-suppressed");
  }, true);
  group.addEventListener("pointerdown", (e) => {
    const p = e as PointerEvent;
    if (p.pointerType !== "touch") return;
    const btn = findBtn(e.target);
    if (!btn) return;
    clearTouch(true); touchTarget = btn; touchX = p.clientX; touchY = p.clientY; touchShown = false; updateShiftX(btn);
    timers.touch = window.setTimeout(() => { timers.touch = undefined; touchShown = true; btn.classList.add("touch-tooltip-open"); }, 480);
  }, { passive: true });
  group.addEventListener("pointermove", (e) => {
    const p = e as PointerEvent;
    if (p.pointerType === "touch" && timers.touch !== undefined && Math.hypot(p.clientX - touchX, p.clientY - touchY) > 10) clearTouch(true);
  }, { passive: true });
  group.addEventListener("pointerup", () => {
    if (timers.touch !== undefined) clearTouch(false);
    if (touchTarget?.classList.contains("touch-tooltip-open")) {
      const target = touchTarget;
      clearT("touchHide");
      timers.touchHide = window.setTimeout(() => { timers.touchHide = undefined; target.classList.remove("touch-tooltip-open"); touchShown = false; }, 900);
    }
  }, { passive: true });
  group.addEventListener("pointercancel", () => clearTouch(true), { passive: true });
}

export function trapFocusInContainer(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== "Tab") return;
  const focusables = Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((el) => !el.hidden);
  if (!focusables.length) return;
  const root = container.getRootNode();
  const active = root instanceof ShadowRoot ? root.activeElement : document.activeElement;
  const target = event.shiftKey
    ? (active === focusables[0] || !container.contains(active) ? focusables[focusables.length - 1] : undefined)
    : (active === focusables[focusables.length - 1] || !container.contains(active) ? focusables[0] : undefined);
  if (target) { event.preventDefault(); target.focus({ preventScroll: true }); }
}
