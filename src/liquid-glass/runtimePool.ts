import type {
  LiquidGlassControlHandle,
  LiquidGlassControlKind,
  LiquidGlassRenderMode,
  LiquidGlassTheme
} from "./contract";
import { warnLiquidGlass } from "./fallback";
import { createGlassCanvas } from "./shadowAdapter";
import {
  createScopedGlassRuntime,
  disposeRuntime,
  type GlassRuntime,
  type GlassViewHandle,
  type GlassViewSpec
} from "./upstream/controls/glass/runtime";

export interface OpticalControlRuntimePoolOptions {
  shadowRoot: ShadowRoot;
  scopeRoot: HTMLElement | null;
  themeRoot: HTMLElement;
  getTheme: () => LiquidGlassTheme;
  resolveColor?: (css: string) => [number, number, number, number];
  canUseWebGL2?: () => boolean;
  runtimeFactory?: () => GlassRuntime | null;
  onRuntimeDisposed?: () => void;
}

export interface OpticalControlAttachOptions {
  kind: Extract<LiquidGlassControlKind, "switch" | "range-slider">;
  host: HTMLElement;
  spec: () => GlassViewSpec;
  onFallback?: (mode: LiquidGlassRenderMode) => void;
}

interface PoolEntry {
  host: HTMLElement;
  canvas: HTMLCanvasElement | null;
  viewHandle: GlassViewHandle | null;
  dispose: () => void;
}

/**
 * Lazy WebGL2 context pool for Switch and RangeSlider optical controls.
 * Zero context is created until the first optical control mounts; when the last
 * optical control disposes (refcount 1 -> 0), the runtime and its WebGL2 context
 * are released immediately. Failures stay isolated to these controls.
 */
export class OpticalControlRuntimePool {
  private readonly options: OpticalControlRuntimePoolOptions;
  private readonly entries = new Set<PoolEntry>();
  private runtime: GlassRuntime | null = null;
  private degraded = false;
  private disposed = false;

  constructor(options: OpticalControlRuntimePoolOptions) {
    this.options = options;
  }

  get activeCount(): number {
    return this.entries.size;
  }

  hasActiveRuntime(): boolean {
    return this.runtime !== null && !this.runtime.isDisposed();
  }

  isDegraded(): boolean {
    return this.degraded;
  }

  attach(opts: OpticalControlAttachOptions): LiquidGlassControlHandle {
    const { kind, host, spec, onFallback } = opts;
    if (this.disposed) {
      return this.createFallbackHandle(kind, host, onFallback, false);
    }

    const canCreate = this.options.canUseWebGL2 ? this.options.canUseWebGL2() : true;
    if (!canCreate) {
      this.degraded = true;
      return this.createFallbackHandle(kind, host, onFallback, true);
    }

    const rt = this.ensureRuntime();
    if (!rt) {
      this.degraded = true;
      warnLiquidGlass("control runtime unavailable, fallback css", { kind });
      return this.createFallbackHandle(kind, host, onFallback, true);
    }

    const canvas = createGlassCanvas(host, kind);
    let viewHandle: GlassViewHandle;
    try {
      viewHandle = rt.createViewSync(canvas, spec);
    } catch (err) {
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      this.degraded = true;
      warnLiquidGlass("control attach failed, fallback css", {
        kind,
        error: err instanceof Error ? err.message : String(err)
      });
      if (this.entries.size === 0) {
        this.releaseRuntime();
      }
      return this.createFallbackHandle(kind, host, onFallback, true);
    }

    let entryDisposed = false;
    const entry: PoolEntry = {
      host,
      canvas,
      viewHandle,
      dispose: () => {
        if (entryDisposed) return;
        entryDisposed = true;
        this.entries.delete(entry);
        viewHandle.dispose();
        canvas.width = 0;
        canvas.height = 0;
        canvas.remove();
        host.removeAttribute("data-glass-control-fallback");
        if (this.entries.size === 0) {
          this.releaseRuntime();
        }
      }
    };
    this.entries.add(entry);

    return {
      kind,
      host,
      canvas,
      view: null,
      update() {
        if (!entryDisposed) viewHandle.invalidate();
      },
      dispose() {
        entry.dispose();
      }
    };
  }

  invalidateAll(): void {
    for (const entry of this.entries) {
      entry.viewHandle?.invalidate();
    }
  }

  resetDegraded(): void {
    this.degraded = false;
  }

  releaseAll(): void {
    for (const entry of [...this.entries]) {
      entry.dispose();
    }
    this.entries.clear();
    this.releaseRuntime();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseAll();
  }

  private ensureRuntime(): GlassRuntime | null {
    if (this.runtime && !this.runtime.isDisposed()) return this.runtime;
    try {
      const factory =
        this.options.runtimeFactory ??
        (() =>
          createScopedGlassRuntime({
            shadowRoot: this.options.shadowRoot,
            scopeRoot: this.options.scopeRoot,
            themeRoot: this.options.themeRoot,
            getTheme: this.options.getTheme,
            resolveColor: this.options.resolveColor
          }));
      const created = factory();
      if (!created) return null;
      this.runtime = created;
      this.degraded = false;
      return created;
    } catch (err) {
      warnLiquidGlass("control runtime init failed, fallback css", {
        error: err instanceof Error ? err.message : String(err)
      });
      return null;
    }
  }

  private releaseRuntime(): void {
    const rt = this.runtime;
    this.runtime = null;
    if (!rt) return;
    rt.dispose();
    disposeRuntime();
    this.options.onRuntimeDisposed?.();
  }

  private createFallbackHandle(
    kind: Extract<LiquidGlassControlKind, "switch" | "range-slider">,
    host: HTMLElement,
    onFallback: ((mode: LiquidGlassRenderMode) => void) | undefined,
    markFallback: boolean
  ): LiquidGlassControlHandle {
    if (markFallback) {
      host.setAttribute("data-glass-control-fallback", "css");
      onFallback?.("css-fallback");
    }
    let released = false;
    return {
      kind,
      host,
      canvas: null,
      view: null,
      update() {
        // Pure CSS fallback reacts to CSS custom properties directly.
      },
      dispose() {
        if (released) return;
        released = true;
        if (markFallback) host.removeAttribute("data-glass-control-fallback");
      }
    };
  }
}
