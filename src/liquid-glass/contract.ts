import type { GlassLens, GlassView } from "./upstream/engine";
import type { GlassViewSpec } from "./upstream/controls/glass/runtime";

export type LiquidGlassTheme = "light" | "dark";
export type LiquidGlassRenderMode =
  | "webgl2"
  | "css-fallback"
  | "reduced-transparency"
  | "forced-colors";
export type LiquidGlassControlKind =
  | "button"
  | "button-group"
  | "lens"
  | "popup"
  | "dialog"
  | "surface"
  | "switch"
  | "range-slider";
export type LiquidGlassBendMode = "bezel" | "edge" | "radial";

export interface LiquidGlassThemeState {
  theme: LiquidGlassTheme;
  renderMode: LiquidGlassRenderMode;
}

export interface LiquidGlassMountOptions {
  theme?: LiquidGlassTheme;
  restoreTimeoutMs?: number;
  settleDelayMs?: number;
}

export interface LiquidControlsMetrics {
  boundCount: number;
  boundSwitches: number;
  boundSegmented: number;
  activeCanvases: number;
  activeContexts: number;
  renderMode: LiquidGlassRenderMode;
}

export interface LiquidGlassControlDescriptor {
  kind: LiquidGlassControlKind;
  host: HTMLElement;
  padX?: number;
  padY?: number;
  padTop?: number;
  padBottom?: number;
  bendMode?: LiquidGlassBendMode;
  strength?: number;
  pull?: boolean;
  cursorLight?: boolean;
  button?: boolean;
  choices?: boolean;
  pressArea?: Element;
  lensFactory?: (
    canvas: HTMLCanvasElement,
    host: HTMLElement,
    refresh: boolean
  ) => GlassLens | null;
  step?: (dt: number, reducedMotion: boolean) => boolean;
  opticalSpec?: () => GlassViewSpec;
  onDrawn?: () => void;
  onFallback?: (mode: LiquidGlassRenderMode) => void;
  onLost?: () => void;
}

export interface LiquidGlassControlHandle {
  readonly kind: LiquidGlassControlKind;
  readonly host: HTMLElement;
  readonly canvas: HTMLCanvasElement | null;
  readonly view: GlassView | null;
  update(): void;
  dispose(): void;
}

export interface LiquidGlassController {
  readonly state: LiquidGlassThemeState;
  update(options: Partial<Pick<LiquidGlassMountOptions, "theme">>): void;
  attachControl?(descriptor: LiquidGlassControlDescriptor): LiquidGlassControlHandle;
  syncControls?(): void;
  getMetrics?(): LiquidControlsMetrics;
  dispose(): void;
}

export interface LiquidGlassGlobalApi {
  readonly version: string;
  mount(shadowRoot: ShadowRoot, host: HTMLElement, options?: LiquidGlassMountOptions): LiquidGlassController;
  update(options: Partial<Pick<LiquidGlassMountOptions, "theme">>): void;
  attachControl?(descriptor: LiquidGlassControlDescriptor): LiquidGlassControlHandle | null;
  syncControls?(): void;
  getMetrics?(): LiquidControlsMetrics | null;
  dispose(): void;
}

declare global {
  var __youmindLiquidGlass: LiquidGlassGlobalApi | undefined;
}
