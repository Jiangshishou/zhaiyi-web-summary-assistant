import { applyNoTranslate } from "../content/noTranslate";
import type {
  LiquidGlassBendMode,
  LiquidGlassControlKind,
  LiquidGlassTheme
} from "./contract";
import { DESIGN_HEIGHT, getDeepActiveElement, type GlassLens, type Rgb } from "./upstream/engine";

export { applyNoTranslate, getDeepActiveElement };

export const LIQUID_GLASS_STYLE_ATTR = "data-ym-liquid-glass-style";
export const LIQUID_GLASS_CANVAS_ATTR = "data-ym-liquid-glass-canvas";
export const LIQUID_GLASS_PROBE_ATTR = "data-ym-liquid-glass-probe";
export const LIQUID_GLASS_LABEL_ATTR = "data-ym-liquid-glass-label";
export const DEFAULT_LENS_STRENGTH = 1;
export const DEFAULT_CONTROL_BEND_MODE: LiquidGlassBendMode = "bezel";

export function buildLiquidControlsCss(): string {
  return [
    ".panel-switch .switch-control,.thinking-toggle .thinking-track{overflow:visible;}",
    '.switch-control[data-glass-switch-active="true"]{background:transparent!important;box-shadow:none!important;transition:none!important;}',
    '.switch-control[data-glass-switch-active="true"]::after{opacity:0!important;transition:none!important;}',
    '.thinking-track[data-glass-switch-active="true"]{background:transparent!important;transition:none!important;}',
    '.thinking-track[data-glass-switch-active="true"] .thinking-thumb{opacity:0!important;transition:none!important;}',
    '.switch-control[data-glass-switch-settling="true"],.switch-control[data-glass-switch-settling="true"]::after,.thinking-track[data-glass-switch-settling="true"],.thinking-track[data-glass-switch-settling="true"] .thinking-thumb{transition:none!important;}',
    ".panel-segmented[data-glass-moving]{overflow:visible!important;}",
    ".panel-segmented[data-glass-moving] .panel-segmented-indicator{opacity:0!important;transition:none!important;}",
    ".panel-segmented[data-glass-moving] .panel-segmented-option{transition:none!important;}",
    '.panel-segmented[data-glass-traveling] .panel-segmented-option[aria-checked="true"]{color:var(--muted)!important;}',
    `canvas[${LIQUID_GLASS_CANVAS_ATTR}]{position:absolute;pointer-events:none;max-width:none!important;}`
  ].join("");
}

export function findBaseStyleElement(shadowRoot: ShadowRoot): HTMLStyleElement | null {
  for (let i = 0; i < shadowRoot.children.length; i += 1) {
    const child = shadowRoot.children[i];
    if (child.tagName === "STYLE" && !child.hasAttribute(LIQUID_GLASS_STYLE_ATTR)) {
      return child as HTMLStyleElement;
    }
  }
  return null;
}

export function mountLiquidGlassStyle(shadowRoot: ShadowRoot, cssText: string): HTMLStyleElement {
  let styleEl = shadowRoot.querySelector<HTMLStyleElement>(`style[${LIQUID_GLASS_STYLE_ATTR}]`);
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.setAttribute(LIQUID_GLASS_STYLE_ATTR, "true");
    applyNoTranslate(styleEl);
  }
  if (styleEl.textContent !== cssText) {
    styleEl.textContent = cssText;
  }
  const baseStyle = findBaseStyleElement(shadowRoot);
  if (baseStyle) {
    if (baseStyle.nextElementSibling !== styleEl) {
      baseStyle.after(styleEl);
    }
  } else if (styleEl.parentNode !== shadowRoot) {
    shadowRoot.appendChild(styleEl);
  }
  return styleEl;
}

export function removeLiquidGlassStyle(shadowRoot: ShadowRoot): void {
  for (const el of shadowRoot.querySelectorAll(`style[${LIQUID_GLASS_STYLE_ATTR}]`)) {
    el.remove();
  }
}

export function getEventTarget(event: Event): EventTarget | null {
  return (typeof event.composedPath === "function" ? event.composedPath()[0] : null) ?? event.target;
}

export function createGlassCanvas(host: HTMLElement, kind: LiquidGlassControlKind): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.setAttribute(LIQUID_GLASS_CANVAS_ATTR, kind);
  canvas.setAttribute("data-glass-skip", "true");
  canvas.setAttribute("aria-hidden", "true");
  applyNoTranslate(canvas);
  canvas.style.position = "absolute";
  canvas.style.pointerEvents = "none";
  canvas.style.maxWidth = "none";
  canvas.style.zIndex = "0";
  host.prepend(canvas);
  return canvas;
}

export interface GlassCanvasBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function computeGlassCanvasBox(
  host: HTMLElement,
  padX = 0,
  padTop = 0,
  padBottom = padTop
): GlassCanvasBox {
  const rect = host.getBoundingClientRect();
  const width = Math.max(0, rect.width + padX * 2);
  const height = Math.max(0, rect.height + padTop + padBottom);
  const left = -padX - (host.clientLeft || 0);
  const top = -padTop - (host.clientTop || 0);
  return { left, top, width, height };
}

export interface GlassLensDefaultOptions {
  padX?: number;
  padY?: number;
  padTop?: number;
  padBottom?: number;
  bendMode?: LiquidGlassBendMode;
  strength?: number;
  color?: Rgb;
  surface?: Rgb;
  frost?: number;
  blur?: number;
  blurMix?: number;
  radius?: number;
  border?: Rgb;
  borderAlpha?: number;
  borderWidth?: number;
  shadow?: number;
  shadowSoftness?: number;
  shadowOffset?: number;
  shadowFlush?: boolean;
  cursorLight?: boolean;
  theme?: LiquidGlassTheme;
  refraction?: GlassLens["refraction"];
}

export function createGlassLensDefaults(
  host: HTMLElement,
  options: GlassLensDefaultOptions = {}
): GlassLens {
  const padX = options.padX ?? 0;
  const padTop = options.padTop ?? options.padY ?? 0;
  const padBottom = options.padBottom ?? options.padY ?? 0;
  const rect = host.getBoundingClientRect();
  const box = computeGlassCanvasBox(host, padX, padTop, padBottom);
  const w = Math.max(2, rect.width);
  const h = Math.max(2, rect.height);
  const unit = Math.max(0.1, h / DESIGN_HEIGHT);
  const hx = w / 2;
  const hy = h / 2;
  const radius = options.radius ?? Math.min(hx, hy);
  const strength =
    typeof options.strength === "number" && Number.isFinite(options.strength)
      ? options.strength
      : DEFAULT_LENS_STRENGTH;
  const bendMode = options.bendMode ?? DEFAULT_CONTROL_BEND_MODE;
  const resolvedTheme = options.theme ?? "dark";
  const defaultSurface: Rgb =
    resolvedTheme === "light" ? [245 / 255, 245 / 255, 246 / 255] : [32 / 255, 29 / 255, 27 / 255];
  const defaultColor: Rgb =
    resolvedTheme === "light" ? [1, 1, 1] : [20 / 255, 20 / 255, 26 / 255];
  const baseRefraction: NonNullable<GlassLens["refraction"]> = options.refraction
    ? { ...options.refraction }
    : bendMode === "radial"
      ? {
          paint: () => false,
          refract: 0,
          magnify: 0,
          dispersion: 0.12,
          blurCenter: 0.35,
          blurEdge: 2.2,
          frost: options.frost ?? 0.55,
          blur: options.blur ?? 6,
          blurMix: options.blurMix ?? 0.6,
          radial: 0.065
        }
      : {
          paint: () => false,
          refract: bendMode === "edge" ? 44 : 0,
          magnify: 0,
          dispersion: 0.12,
          blurCenter: 0.35,
          blurEdge: 2.2,
          frost: options.frost ?? 0.55,
          blur: options.blur ?? 6,
          blurMix: options.blurMix ?? 0.6,
          ...(bendMode === "bezel"
            ? { bezel: { depth: Math.max(4, Math.min(hx, hy) * 0.6), bend: 10, zoom: 1, split: 0.024, shine: 0.5 } }
            : {})
        };

  return {
    left: box.left,
    top: box.top,
    width: Math.max(2, box.width),
    height: Math.max(2, box.height),
    unit,
    cx: padX + hx,
    cy: padTop + hy,
    hx,
    hy,
    radius,
    bodyX: 0,
    bevel: Math.max(4, Math.min(hx, hy) * 0.42),
    shadow: options.shadow ?? 0.12,
    shadowSoftness: options.shadowSoftness ?? 34,
    shadowOffset: options.shadowOffset ?? 22,
    shadowFlush: options.shadowFlush,
    strength,
    color: options.color ?? defaultColor,
    surface: options.surface ?? defaultSurface,
    edgeClear: 0.2,
    border: options.border,
    borderAlpha: options.borderAlpha ?? (resolvedTheme === "light" ? 0.08 : 0.28),
    borderWidth: options.borderWidth,
    refraction: baseRefraction,
    cursorLight: options.cursorLight ?? true,
    screenX: rect.left + hx,
    screenY: rect.top + hy
  };
}

function clearDataGlassAttributes(el: Element): void {
  const names = [...el.getAttributeNames()];
  for (const name of names) {
    if (name.startsWith("data-glass-")) {
      el.removeAttribute(name);
    }
  }
}

export function cleanupShadowRootArtifacts(
  shadowRoot: ShadowRoot,
  host: HTMLElement,
  scopeRoot: HTMLElement | null
): void {
  removeLiquidGlassStyle(shadowRoot);
  for (const canvas of shadowRoot.querySelectorAll(`canvas[${LIQUID_GLASS_CANVAS_ATTR}]`)) {
    (canvas as HTMLCanvasElement).width = 0;
    (canvas as HTMLCanvasElement).height = 0;
    canvas.remove();
  }
  for (const probe of shadowRoot.querySelectorAll(`[${LIQUID_GLASS_PROBE_ATTR}]`)) {
    probe.remove();
  }
  for (const label of shadowRoot.querySelectorAll(`[${LIQUID_GLASS_LABEL_ATTR}]`)) {
    label.replaceWith(...label.childNodes);
  }
  for (const tagged of shadowRoot.querySelectorAll("*")) {
    clearDataGlassAttributes(tagged);
  }
  clearDataGlassAttributes(host);
  if (scopeRoot) {
    delete scopeRoot.dataset.glassTempo;
    clearDataGlassAttributes(scopeRoot);
  }
}
