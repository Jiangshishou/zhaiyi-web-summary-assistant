import type {
  LiquidControlsMetrics,
  LiquidGlassController,
  LiquidGlassMountOptions,
  LiquidGlassRenderMode,
  LiquidGlassThemeState
} from "./contract";
import { LiquidControlsInteractionManager } from "./controlsInteraction";
import {
  applyFallbackAttribute,
  getCachedWebGL2Capability,
  isReducedMotionPreferred,
  probeWebGL2Capability,
  resolveStaticA11yMode,
  warnLiquidGlass,
  watchA11yFallbackPreferences,
  type FallbackProbeOptions
} from "./fallback";
import { scheduleShaderPrewarm } from "./shaderPrewarm";
import {
  buildLiquidControlsCss,
  cleanupShadowRootArtifacts,
  mountLiquidGlassStyle
} from "./shadowAdapter";
import { resetDrawCache, setFontSource } from "./upstream/controls/glass/draw";
import type { GlassRuntime } from "./upstream/controls/glass/runtime";
import { resetSnapshotCache } from "./upstream/dom-snapshot";
import { setGlassTempoTarget } from "./upstream/engine";

export interface CreateLiquidControlsControllerOptions extends LiquidGlassMountOptions, FallbackProbeOptions {
  controlRuntimeFactory?: () => GlassRuntime | null;
  autoBindControls?: boolean;
  prewarm?: boolean;
}

export function createLiquidControlsController(
  shadowRoot: ShadowRoot,
  host: HTMLElement,
  options: CreateLiquidControlsControllerOptions = {}
): LiquidGlassController {
  const scopeRoot = shadowRoot.querySelector<HTMLElement>(".panel") ?? host;
  const staticMode = resolveStaticA11yMode();
  const state: LiquidGlassThemeState = {
    theme: options.theme ?? (host.getAttribute("data-theme") === "light" ? "light" : "dark"),
    renderMode: staticMode ?? "webgl2"
  };
  const ac = new AbortController();
  let disposed = false;
  let webglProbed = false;
  let webglSupported = true;
  let manager: LiquidControlsInteractionManager | null = null;
  let cancelPrewarm: (() => void) | null = null;

  const startPrewarmIfAllowed = () => {
    if (
      disposed ||
      cancelPrewarm ||
      options.prewarm === false ||
      options.autoBindControls === false ||
      options.controlRuntimeFactory ||
      state.renderMode !== "webgl2" ||
      resolveStaticA11yMode() !== null ||
      isReducedMotionPreferred()
    ) {
      return;
    }
    cancelPrewarm = scheduleShaderPrewarm({ probeWebGL2: options.probeWebGL2 });
  };

  const canActivateWebGL2 = (): boolean => {
    const a11y = resolveStaticA11yMode();
    if (a11y) {
      state.renderMode = a11y;
      applyFallbackAttribute(host, a11y);
      return false;
    }
    if (isReducedMotionPreferred()) return false;
    if (!webglProbed) {
      webglProbed = true;
      const cap = options.probeWebGL2
        ? options.probeWebGL2()
        : (getCachedWebGL2Capability() ?? probeWebGL2Capability());
      if (!cap.available || cap.software) {
        webglSupported = false;
        state.renderMode = "css-fallback";
        applyFallbackAttribute(host, "css-fallback");
        warnLiquidGlass("webgl2 unavailable, fallback css", { renderer: cap.renderer });
        return false;
      }
      webglSupported = true;
      state.renderMode = "webgl2";
      applyFallbackAttribute(host, "webgl2");
    }
    return webglSupported && state.renderMode === "webgl2";
  };

  setGlassTempoTarget(scopeRoot);
  setFontSource(scopeRoot);
  mountLiquidGlassStyle(shadowRoot, buildLiquidControlsCss());
  applyFallbackAttribute(host, state.renderMode);

  const onModeChange = (nextMode: LiquidGlassRenderMode) => {
    if (disposed || nextMode === state.renderMode) return;
    state.renderMode = nextMode;
    applyFallbackAttribute(host, nextMode);
    if (nextMode !== "webgl2") {
      cancelPrewarm?.();
      cancelPrewarm = null;
      manager?.deactivateAll();
    } else {
      webglProbed = false;
      webglSupported = true;
      manager?.resetDegraded();
      manager?.sync();
      startPrewarmIfAllowed();
    }
  };

  watchA11yFallbackPreferences(onModeChange, ac.signal, { probeWebGL2: options.probeWebGL2 });

  if (options.autoBindControls !== false) {
    manager = new LiquidControlsInteractionManager({
      shadowRoot,
      host,
      getScopeRoot: () => shadowRoot.querySelector<HTMLElement>(".panel") ?? host,
      getTheme: () => state.theme,
      canActivateWebGL2,
      settleDelayMs: options.settleDelayMs,
      restoreTimeoutMs: options.restoreTimeoutMs,
      controlRuntimeFactory: options.controlRuntimeFactory,
      onPermanentFallback: () => {
        webglSupported = false;
        state.renderMode = "css-fallback";
        applyFallbackAttribute(host, "css-fallback");
      }
    });
    manager.sync();
  }
  startPrewarmIfAllowed();

  return {
    get state() {
      return state;
    },
    update(next) {
      if (disposed) return;
      if (next.theme) state.theme = next.theme;
      mountLiquidGlassStyle(shadowRoot, buildLiquidControlsCss());
      manager?.refreshTheme();
    },
    syncControls() {
      if (disposed) return;
      mountLiquidGlassStyle(shadowRoot, buildLiquidControlsCss());
      manager?.sync();
    },
    getMetrics(): LiquidControlsMetrics {
      return {
        boundCount: manager?.boundCount ?? 0,
        boundSwitches: manager?.boundSwitches ?? 0,
        boundSegmented: manager?.boundSegmented ?? 0,
        activeCanvases: manager?.activeCanvases ?? 0,
        activeContexts: manager?.activeContexts ?? 0,
        renderMode: state.renderMode
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      manager?.dispose();
      manager = null;
      cancelPrewarm?.();
      cancelPrewarm = null;
      ac.abort();
      resetSnapshotCache();
      resetDrawCache();
      setGlassTempoTarget(null);
      cleanupShadowRootArtifacts(shadowRoot, host, scopeRoot);
    }
  };
}
