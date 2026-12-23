import { renderKubaiIcon } from "./panelIcons";
import { escapeAttribute, escapeHtml } from "./htmlEscape";
import type { Settings } from "../shared/types";

interface SegmentedControlOption { value: string; label: string; disabled?: boolean; }
interface SegmentedControlOptions { name: string; ariaLabel: string; value: string; options: SegmentedControlOption[]; }
export interface SettingsSelectOption { value: string; label: string; ariaLabel?: string; isAction?: boolean; icon?: "plus"; }

export const SEGMENTED_CONTROL_CSS = `.panel-segmented { position: relative; display: inline-flex; box-sizing: border-box; height: 34px; padding: var(--settings-segmented-pad, 3px); border-radius: 999px; background: var(--surface-secondary, #edf0f3); isolation: isolate; }
.panel-segmented-indicator { position: absolute; left: 0; top: var(--settings-segmented-pad, 3px); height: 28px; border-radius: 999px; background: var(--bg-elevated, #fff); box-shadow: 0 1px 4px var(--shadow-color-light, rgba(15,23,42,0.08)); pointer-events: none; z-index: -1; transition: transform 200ms cubic-bezier(0.22,1,0.36,1), width 200ms cubic-bezier(0.22,1,0.36,1); }
.panel-segmented-option { flex: 1 1 0; min-width: 0; position: relative; border: 0; border-radius: 999px; padding: 0 12px; font: inherit; color: inherit; background: transparent; cursor: pointer; }
.panel-segmented-option:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; } .panel-segmented-option:disabled { opacity: 0.45; cursor: default; }
@media (prefers-reduced-motion: reduce) { .panel-segmented-indicator { transition: none; } }
@media (forced-colors: active) { .panel-segmented { background: Canvas; color: CanvasText; border: 1px solid CanvasText; } .panel-segmented-indicator { background: Highlight; box-shadow: none; } .panel-segmented-option[aria-checked="true"] { color: HighlightText; } }`;

const boundSegmentedControls = new WeakSet<HTMLElement>();

export function renderSegmentedControl({ name, ariaLabel, value, options }: SegmentedControlOptions): string {
  const selected = options.find((o) => o.value === value && !o.disabled) ?? options.find((o) => !o.disabled);
  const items = options.map((o) => {
    const checked = o === selected;
    return `<button type="button" class="panel-segmented-option" role="radio" aria-checked="${checked}" tabindex="${checked ? 0 : -1}" data-value="${escapeAttribute(o.value)}" ${o.disabled ? 'disabled aria-disabled="true"' : ""}>${escapeHtml(o.label)}</button>`;
  }).join("");
  return `<div class="panel-segmented" role="radiogroup" aria-label="${escapeAttribute(ariaLabel)}" data-panel-segmented="${escapeAttribute(name)}"><span class="panel-segmented-indicator" aria-hidden="true"></span>${items}<input type="hidden" name="${escapeAttribute(name)}" data-panel-setting="${escapeAttribute(name)}" value="${escapeAttribute(selected?.value ?? "")}" /></div>`;
}

export function syncSegmentedControlIndicator(container: HTMLElement): void {
  for (const group of container.matches(".panel-segmented") ? [container] : [...container.querySelectorAll<HTMLElement>(".panel-segmented")]) {
    const buttons = () => [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const sync = () => {
      const selected = buttons().find((b) => b.getAttribute("aria-checked") === "true" && !b.disabled);
      const indicator = group.querySelector<HTMLElement>(".panel-segmented-indicator");
      if (!indicator) return;
      indicator.hidden = !selected;
      if (!selected) return;
      const gRect = group.getBoundingClientRect(), rect = selected.getBoundingClientRect();
      if (gRect.width <= 0 || rect.width <= 0) return;
      indicator.style.width = `${rect.width}px`;
      indicator.style.transform = `translateX(${rect.left - gRect.left - group.clientLeft + group.scrollLeft}px)`;
    };
    const select = (btn: HTMLButtonElement) => {
      if (btn.disabled) return;
      const changed = btn.getAttribute("aria-checked") !== "true";
      for (const opt of buttons()) { const checked = opt === btn; opt.setAttribute("aria-checked", String(checked)); opt.tabIndex = checked ? 0 : -1; }
      const input = group.querySelector<HTMLInputElement>('input[type="hidden"]');
      if (input) input.value = btn.dataset.value ?? "";
      sync();
      if (changed && input) { input.dispatchEvent(new Event("input", { bubbles: true, composed: true })); input.dispatchEvent(new Event("change", { bubbles: true, composed: true })); }
    };
    if (!boundSegmentedControls.has(group)) {
      boundSegmentedControls.add(group);
      group.addEventListener("click", (e) => { const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[role="radio"]') : null; if (btn && group.contains(btn)) select(btn); });
      group.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        const enabled = buttons().filter((b) => !b.disabled), idx = enabled.indexOf(e.target as HTMLButtonElement);
        if (idx < 0 || !enabled.length) return;
        e.preventDefault();
        const step = (e.key === "ArrowRight" ? 1 : -1) * (getComputedStyle(group).direction === "rtl" ? -1 : 1);
        const next = e.key === "Home" ? 0 : e.key === "End" ? enabled.length - 1 : (idx + step + enabled.length) % enabled.length;
        enabled[next].focus(); select(enabled[next]);
      });
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => sync());
        ro.observe(group);
      }
    }
    sync();
  }
}

export function renderActiveIndicator(isActive: boolean): string {
  return isActive ? `<span class="liquid-option-active-indicator" aria-hidden="true">${renderKubaiIcon("check", { motion: false })}</span>` : "";
}

export function renderSettingsSelect(key: string, selected: string, options: SettingsSelectOption[], hiddenAttributes?: string, extraClass = ""): string {
  const matched = options.find((o) => o.value === selected), label = matched?.label ?? "";
  const items = options.map((o, i) => {
    const active = o.value === selected;
    const cls = ["liquid-option", active ? "active" : "", o.isAction ? "liquid-option-action" : ""].filter(Boolean).join(" ");
    const aria = o.ariaLabel && o.ariaLabel !== o.label ? ` aria-label="${escapeAttribute(o.ariaLabel)}"` : "";
    return `<button class="${cls}" style="--opt-i: ${i};" data-action="panel-select-option" data-setting-key="${escapeAttribute(key)}" data-value="${escapeAttribute(o.value)}" type="button" role="menuitem"${aria}>${o.icon ? renderKubaiIcon(o.icon) : ""}<span class="liquid-option-label">${escapeHtml(o.label)}</span>${renderActiveIndicator(active)}</button>`;
  }).join("");
  return `<details class="${escapeAttribute(`settings-select${extraClass ? ` ${extraClass}` : ""}`)}" data-panel-select="${escapeAttribute(key)}"><summary class="settings-select-trigger" aria-label="${escapeAttribute(matched?.ariaLabel ?? label)}"><span class="settings-select-label">${escapeHtml(label)}</span>${renderKubaiIcon("chevron-down")}</summary><div class="liquid-menu settings-select-menu" role="menu">${items}</div><input type="hidden" ${hiddenAttributes ?? `data-panel-setting="${escapeAttribute(key)}"`} value="${escapeAttribute(matched ? matched.value : selected)}" /></details>`;
}

export function renderPanelSwitch(key: keyof Pick<Settings, "autoSummarize">, label: string, checked: boolean): string {
  return `<label class="settings-row panel-switch"><input type="checkbox" data-panel-setting="${key}" ${checked ? "checked" : ""} /><span>${label}</span><span class="switch-control" aria-hidden="true"></span></label>`;
}
