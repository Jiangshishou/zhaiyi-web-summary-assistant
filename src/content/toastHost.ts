import { applyNoTranslate } from "./noTranslate";
import { renderKubaiIcon } from "./panelIcons";
import { setTrustedInnerHTML } from "./trustedHtml";

export type ToastKind = "info" | "success" | "error";

const TOAST_DURATION = 2500, EXIT_MS = 120;
let toastRoot: HTMLElement | null = null, mountedRoot: ShadowRoot | null = null;
let themeObserver: MutationObserver | null = null, bottomOffset = 24;
let disposeToast: (() => void) | null = null, replacementTimer: ReturnType<typeof setTimeout> | undefined;

const TOAST_CSS = `.ym-toast-container { position: absolute; left: 0; right: 0; bottom: var(--ym-toast-bottom, 24px); z-index: 99999; display: flex; justify-content: center; pointer-events: none; transition: bottom 200ms cubic-bezier(0.22, 1, 0.36, 1); }
.ym-toast { position: relative; display: inline-flex; align-items: center; box-sizing: border-box; min-height: 36px; max-width: calc(100% - 24px); gap: 8px; padding: 6px 12px 6px 8px; border-radius: 14px; background: var(--ym-toast-bg); color: var(--ym-toast-text); border: 1px solid var(--ym-toast-border); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 12px 28px rgba(15, 23, 42, 0.10), 0 2px 8px rgba(15, 23, 42, 0.05), inset 0 1px 0 var(--ym-toast-edge), inset -1px -1px 0 rgba(148, 163, 184, 0.12); font-family: var(--ym-font-sans, ui-sans-serif, system-ui, sans-serif); font-size: 13px; font-weight: 500; line-height: 1.4; overflow: hidden; overflow-wrap: anywhere; pointer-events: auto; opacity: 0; transform: translateY(6px) scale(0.96); transform-origin: center; transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms cubic-bezier(0.22, 1, 0.36, 1); }
.ym-toast.ym-toast-visible { opacity: 1; transform: translateY(0) scale(1); } .ym-toast.ym-toast-exit { opacity: 0; transform: translateY(4px) scale(0.97); transition: transform 120ms cubic-bezier(0.4, 0, 1, 1), opacity 120ms cubic-bezier(0.4, 0, 1, 1); }
.ym-toast-badge { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 22px; height: 22px; border-radius: 8px; color: var(--ym-toast-accent); background: color-mix(in srgb, currentColor 12%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 18%, transparent); } .ym-toast-success .ym-toast-badge { color: var(--ym-toast-success); } .ym-toast-error .ym-toast-badge { color: var(--ym-toast-danger); }
.ym-toast-success.ym-toast-visible::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(105deg, transparent 35%, var(--ym-toast-glint) 50%, transparent 65%); animation: ym-toast-sheen 700ms ease-out 1; } @keyframes ym-toast-sheen { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
@media (prefers-reduced-transparency: reduce) { .ym-toast { background: var(--ym-toast-solid); backdrop-filter: none; -webkit-backdrop-filter: none; } }
@media (forced-colors: active) { .ym-toast { background: Canvas; color: CanvasText; border-color: CanvasText; box-shadow: none; backdrop-filter: none; } .ym-toast-badge { color: CanvasText; border: 1px solid CanvasText; } .ym-toast-success.ym-toast-visible::after { display: none; } }
@media (prefers-reduced-motion: reduce) { .ym-toast-container { transition: none; } .ym-toast, .ym-toast.ym-toast-visible, .ym-toast.ym-toast-exit { transform: none; transition: opacity 120ms linear; } .ym-toast-success.ym-toast-visible::after { animation: none; display: none; } }`;

const LIGHT_VARS = "--ym-toast-bg:linear-gradient(180deg,#ffffff 0%,#f8f9fb 100%);--ym-toast-solid:#f8f9fb;--ym-toast-text:#1f2024;--ym-toast-border:#e7e7e9;--ym-toast-edge:rgba(255,255,255,0.9);--ym-toast-glint:rgba(255,255,255,0.24);--ym-toast-accent:#3f686d;--ym-toast-danger:#b4544a;--ym-toast-success:#5f7d57;";
const DARK_VARS = "--ym-toast-bg:rgba(41,37,34,0.95);--ym-toast-solid:#292522;--ym-toast-text:#efeae4;--ym-toast-border:#3b3532;--ym-toast-edge:rgba(255,255,255,0.12);--ym-toast-glint:rgba(255,255,255,0.06);--ym-toast-accent:#6ba8b0;--ym-toast-danger:#c97b6b;--ym-toast-success:#7a9a72;";

export function setToastBottomOffset(px: number): void {
  bottomOffset = Number.isFinite(px) ? Math.max(0, px) : 24;
  toastRoot?.style.setProperty("--ym-toast-bottom", `${bottomOffset}px`);
}

export function mountToaster(root: ShadowRoot): void {
  if (mountedRoot === root && toastRoot?.parentNode === root) return;
  clearTimeout(replacementTimer); disposeToast?.(); themeObserver?.disconnect(); toastRoot?.remove();
  mountedRoot?.querySelector("style[data-ym-toaster]")?.remove();
  mountedRoot = root;
  const style = document.createElement("style");
  style.dataset.ymToaster = ""; style.textContent = TOAST_CSS;
  root.appendChild(style);
  const container = document.createElement("div");
  container.className = "ym-toast-container"; applyNoTranslate(container);
  const updateTheme = () => {
    container.style.cssText = root.host.getAttribute("data-theme") === "light" ? LIGHT_VARS : DARK_VARS;
    container.style.setProperty("--ym-toast-bottom", `${bottomOffset}px`);
  };
  updateTheme(); root.appendChild(container); toastRoot = container;
  themeObserver = new MutationObserver(updateTheme);
  themeObserver.observe(root.host, { attributes: true, attributeFilter: ["data-theme"] });
}

export function showToast(text: string, kind: ToastKind = "info"): void {
  if (!toastRoot) return;
  clearTimeout(replacementTimer);
  const old = toastRoot.querySelector<HTMLElement>(".ym-toast");
  disposeToast?.();
  if (old) {
    old.classList.remove("ym-toast-visible"); old.classList.add("ym-toast-exit");
    replacementTimer = setTimeout(() => { replacementTimer = undefined; old.remove(); showToast(text, kind); }, EXIT_MS);
    return;
  }
  const el = document.createElement("div");
  el.className = `ym-toast ym-toast-${kind}`; el.tabIndex = 0; applyNoTranslate(el);
  el.setAttribute("role", "status"); el.setAttribute("aria-live", kind === "error" ? "assertive" : "polite"); el.setAttribute("aria-atomic", "true");
  const badge = document.createElement("span");
  badge.className = "ym-toast-badge"; badge.setAttribute("aria-hidden", "true");
  setTrustedInnerHTML(badge, renderKubaiIcon(kind === "success" ? "check" : kind === "error" ? "x" : "info", { size: 14, motion: false }));
  const label = document.createElement("span");
  label.textContent = text;
  el.replaceChildren(badge, label); toastRoot.appendChild(el);

  let timer: ReturnType<typeof setTimeout> | undefined, frame: number | undefined, hovering = false, focused = false, exiting = false;
  const cancelTimer = () => { clearTimeout(timer); timer = undefined; };
  const exit = () => {
    if (exiting) return;
    exiting = true; cancelTimer(); if (frame !== undefined) cancelAnimationFrame(frame);
    el.classList.remove("ym-toast-visible"); el.classList.add("ym-toast-exit");
    timer = setTimeout(() => { dispose(); el.remove(); }, EXIT_MS);
  };
  const schedule = (delay: number) => { if (!exiting) { cancelTimer(); if (!hovering && !focused) timer = setTimeout(exit, delay); } };
  const listeners: Array<[string, EventListener]> = [
    ["mouseenter", () => { hovering = true; if (!exiting) cancelTimer(); }],
    ["mouseleave", () => { hovering = false; schedule(600); }],
    ["focusin", () => { focused = true; if (!exiting) cancelTimer(); }],
    ["focusout", () => { focused = false; schedule(600); }],
    ["keydown", ((e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); exit(); } }) as EventListener]
  ];
  for (const [ev, fn] of listeners) el.addEventListener(ev, fn);
  const dispose = () => {
    cancelTimer(); if (frame !== undefined) cancelAnimationFrame(frame);
    for (const [ev, fn] of listeners) el.removeEventListener(ev, fn);
    if (disposeToast === dispose) disposeToast = null;
  };
  disposeToast = dispose;
  frame = requestAnimationFrame(() => { frame = undefined; el.classList.add("ym-toast-visible"); });
  schedule(TOAST_DURATION);
}
