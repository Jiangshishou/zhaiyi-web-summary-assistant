import type {
  LiquidControlsMetrics,
  LiquidGlassControlDescriptor,
  LiquidGlassControlHandle,
  LiquidGlassController,
  LiquidGlassGlobalApi,
  LiquidGlassRenderMode
} from "./contract";
import {
  createLiquidControlsController,
  type CreateLiquidControlsControllerOptions
} from "./controlsController";
import {
  applyFallbackAttribute,
  isReducedMotionPreferred,
  probeWebGL2Capability,
  resolveStaticA11yMode,
  warnContextLostFallback,
  warnLiquidGlass
} from "./fallback";
import { OpticalControlRuntimePool } from "./runtimePool";
import { createGlassCanvas, createGlassLensDefaults } from "./shadowAdapter";
import { resetSnapshotCache } from "./upstream/dom-snapshot";
import { createScopedGlassEngine, type GlassEngine, type GlassView } from "./upstream/engine";

export { createLiquidControlsController, type CreateLiquidControlsControllerOptions };

export type CreateLiquidGlassControllerOptions = CreateLiquidControlsControllerOptions;

/**
 * Full controller with `attachControl()` retained for unit testing engine/pool isolation.
 * Production builds bundle `src/liquid-glass/entry.ts`, which only ships `createLiquidControlsController`.
 */
export function createLiquidGlassController(
  shadowRoot: ShadowRoot,
  host: HTMLElement,
  options: CreateLiquidGlassControllerOptions = {}
): LiquidGlassController {
  const base = createLiquidControlsController(shadowRoot, host, options);
  const scopeRoot = shadowRoot.querySelector<HTMLElement>(".panel") ?? host;
  let disposed = false;
  let webglProbed = false;
  let webglSupported = true;
  let engine: GlassEngine | null = null;
  const attachedControls = new Set<LiquidGlassControlHandle>();

  const ensureWebGL2Probed = (): boolean => {
    const a11y = resolveStaticA11yMode();
    if (a11y) {
      base.state.renderMode = a11y;
      applyFallbackAttribute(host, a11y);
      return false;
    }
    if (isReducedMotionPreferred()) return false;
    if (!webglProbed) {
      webglProbed = true;
      const cap = (options.probeWebGL2 ?? probeWebGL2Capability)();
      if (!cap.available || cap.software) {
        webglSupported = false;
        base.state.renderMode = "css-fallback";
        applyFallbackAttribute(host, "css-fallback");
        warnLiquidGlass("webgl2 unavailable, fallback css", { renderer: cap.renderer });
        return false;
      }
      webglSupported = true;
      base.state.renderMode = "webgl2";
      applyFallbackAttribute(host, "webgl2");
    }
    return webglSupported && base.state.renderMode === "webgl2";
  };

  const controlPool = new OpticalControlRuntimePool({
    shadowRoot,
    scopeRoot,
    themeRoot: host,
    getTheme: () => base.state.theme,
    resolveColor: (css) => (engine ? engine.resolveColor(css) : [0.96, 0.97, 0.98, 1]),
    canUseWebGL2: ensureWebGL2Probed,
    runtimeFactory: options.controlRuntimeFactory
  });

  const destroyMainEngine = () => {
    if (!engine) return;
    const current = engine;
    engine = null;
    current.dispose();
  };

  const ensureMainEngine = (): GlassEngine | null => {
    if (disposed || !ensureWebGL2Probed()) return null;
    if (engine && !engine.isDisposed()) return engine;
    engine = createScopedGlassEngine({
      shadowRoot,
      scopeRoot,
      themeRoot: host,
      getTheme: () => base.state.theme,
      restoreTimeoutMs: options.restoreTimeoutMs,
      onPermanentFallback: ({ lossCount, reason }) => {
        if (disposed) return;
        engine = null;
        controlPool.releaseAll();
        resetSnapshotCache();
        webglSupported = false;
        base.state.renderMode = "css-fallback";
        applyFallbackAttribute(host, "css-fallback");
        warnContextLostFallback(lossCount, reason);
      }
    });
    if (!engine) {
      warnLiquidGlass("webgl2 unavailable, fallback css", { renderer: "engine-init-failed" });
      webglSupported = false;
      base.state.renderMode = "css-fallback";
      applyFallbackAttribute(host, "css-fallback");
    }
    return engine;
  };

  return {
    get state() {
      return base.state;
    },
    update(next) {
      base.update(next);
      engine?.invalidateColors();
    },
    attachControl(descriptor: LiquidGlassControlDescriptor): LiquidGlassControlHandle {
      if (disposed) {
        return { kind: descriptor.kind, host: descriptor.host, canvas: null, view: null, update() {}, dispose() {} };
      }
      if (descriptor.kind === "switch" || descriptor.kind === "range-slider") {
        const h = controlPool.attach({
          kind: descriptor.kind,
          host: descriptor.host,
          spec: descriptor.opticalSpec ?? (() => {
            const rect = descriptor.host.getBoundingClientRect();
            const w = Math.max(2, rect.width || 44);
            const hPx = Math.max(2, rect.height || 24);
            return {
              width: w, height: hPx, unit: hPx / 120,
              draw: () => ({
                x: 60, y: 60, hx: 50, hy: 50, radius: 50, bevel: 24, refract: 0, mag: 0, disp: 0,
                blurCenter: 0.35, blurEdge: 2.2, frost: 0.4, rim: 0.55, caustic: 0.08, inner: 0.1,
                topRefl: 0.3, shadowOpacity: 0.12, shadowSoftness: 34, shadowOffset: 22,
                stretchX: 1, stretchY: 1, shiftX: 0
              })
            };
          }),
          onFallback: descriptor.onFallback
        });
        attachedControls.add(h);
        const origDispose = h.dispose.bind(h);
        const wrapped: LiquidGlassControlHandle = {
          ...h,
          dispose() { attachedControls.delete(wrapped); origDispose(); }
        };
        return wrapped;
      }

      const activeEngine = ensureMainEngine();
      if (!activeEngine) {
        const mode: LiquidGlassRenderMode = base.state.renderMode;
        descriptor.host.setAttribute("data-glass-fallback", mode);
        descriptor.onFallback?.(mode);
        const fb: LiquidGlassControlHandle = {
          kind: descriptor.kind, host: descriptor.host, canvas: null, view: null, update() {},
          dispose() { attachedControls.delete(fb); descriptor.host.removeAttribute("data-glass-fallback"); }
        };
        attachedControls.add(fb);
        return fb;
      }

      const canvas = createGlassCanvas(descriptor.host, descriptor.kind);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        canvas.width = 0; canvas.height = 0; canvas.remove();
        descriptor.onFallback?.("css-fallback");
        const nc: LiquidGlassControlHandle = {
          kind: descriptor.kind, host: descriptor.host, canvas: null, view: null, update() {},
          dispose() { attachedControls.delete(nc); }
        };
        attachedControls.add(nc);
        return nc;
      }

      const view: GlassView = {
        canvas, ctx, dirty: true, visible: true,
        button: descriptor.button ?? (descriptor.kind === "button" || descriptor.kind === "button-group"),
        pull: descriptor.pull ?? descriptor.kind === "button",
        choices: descriptor.choices,
        pressArea: descriptor.pressArea,
        step: descriptor.step ?? (() => false),
        lens: (refresh) => {
          if (descriptor.lensFactory) {
            const custom = descriptor.lensFactory(canvas, descriptor.host, refresh);
            if (!custom) return null;
            return Number.isFinite(custom.strength) ? custom : { ...custom, strength: 1 };
          }
          return createGlassLensDefaults(descriptor.host, {
            padX: descriptor.padX, padY: descriptor.padY, padTop: descriptor.padTop, padBottom: descriptor.padBottom,
            bendMode: descriptor.bendMode, strength: descriptor.strength, cursorLight: descriptor.cursorLight, theme: base.state.theme
          });
        },
        drawn: () => { descriptor.host.setAttribute("data-glass-ready", "true"); descriptor.onDrawn?.(); },
        lost: () => { descriptor.host.removeAttribute("data-glass-ready"); descriptor.onLost?.(); }
      };

      activeEngine.add(view);
      let controlDisposed = false;
      const handle: LiquidGlassControlHandle = {
        kind: descriptor.kind, host: descriptor.host, canvas, view,
        update() { if (!controlDisposed) { view.dirty = true; activeEngine.wake(); } },
        dispose() {
          if (controlDisposed) return;
          controlDisposed = true;
          attachedControls.delete(handle);
          activeEngine.remove(view);
          canvas.width = 0; canvas.height = 0; canvas.remove();
          descriptor.host.removeAttribute("data-glass-ready");
        }
      };
      attachedControls.add(handle);
      return handle;
    },
    syncControls() {
      base.syncControls?.();
    },
    getMetrics(): LiquidControlsMetrics {
      const m = base.getMetrics!();
      return {
        ...m,
        activeCanvases: m.activeCanvases + attachedControls.size,
        activeContexts: m.activeContexts + (engine && !engine.isDisposed() ? 1 : 0) + (controlPool.hasActiveRuntime() ? 1 : 0)
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const control of [...attachedControls]) control.dispose();
      attachedControls.clear();
      controlPool.dispose();
      destroyMainEngine();
      base.dispose();
    }
  };
}

let activeController: LiquidGlassController | undefined;
const api: LiquidGlassGlobalApi = {
  version: "0.0",
  mount(shadowRoot, host, options = {}) {
    activeController?.dispose();
    activeController = createLiquidGlassController(shadowRoot, host, options);
    return activeController;
  },
  update(options) { activeController?.update(options); },
  attachControl(descriptor) { return activeController?.attachControl ? activeController.attachControl(descriptor) : null; },
  syncControls() { activeController?.syncControls?.(); },
  getMetrics() { return activeController?.getMetrics ? activeController.getMetrics() : null; },
  dispose() { activeController?.dispose(); }
};
void api;
