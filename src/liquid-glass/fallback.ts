import type { LiquidGlassRenderMode } from "./contract";

export const LOG_PREFIX = "[YouMind] liquid-controls:";
export const SOFTWARE_RENDERER_RE = /swiftshader|llvmpipe/i;

export interface WebGL2Capability {
  available: boolean;
  software: boolean;
  renderer: string;
}

export interface FallbackProbeOptions {
  probeWebGL2?: () => WebGL2Capability;
}

export function warnLiquidGlass(reason: string, evidence?: Record<string, unknown>): void {
  if (evidence) {
    console.warn(`${LOG_PREFIX} ${reason}`, evidence);
  } else {
    console.warn(`${LOG_PREFIX} ${reason}`);
  }
}

export function warnContextLostFallback(lossCount: number, reason: string): void {
  warnLiquidGlass("webgl context lost, fallback css", { lossCount, reason });
}

export function matchesMedia(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia(query).matches);
}

export function isReducedMotionPreferred(): boolean {
  return matchesMedia("(prefers-reduced-motion: reduce)");
}

export function resolveStaticA11yMode(): Exclude<LiquidGlassRenderMode, "css-fallback"> | null {
  if (matchesMedia("(forced-colors: active)")) {
    return "forced-colors";
  }
  if (matchesMedia("(prefers-reduced-transparency: reduce)")) {
    return "reduced-transparency";
  }
  return null;
}

let cachedCapability: WebGL2Capability | null = null;

export function inspectWebGL2Context(gl: WebGL2RenderingContext): WebGL2Capability {
  let renderer = "";
  try {
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    if (debugInfo) {
      const unmasked = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === "string") renderer = unmasked;
    }
  } catch {
    // Ignore extension errors and fall back to standard RENDERER string.
  }
  if (!renderer) {
    const fallback = gl.getParameter(gl.RENDERER);
    renderer = typeof fallback === "string" ? fallback : "";
  }
  const software = SOFTWARE_RENDERER_RE.test(renderer);
  return { available: true, software, renderer: renderer || "unknown" };
}

export function getCachedWebGL2Capability(): WebGL2Capability | null {
  return cachedCapability;
}

export function setCachedWebGL2Capability(cap: WebGL2Capability | null): void {
  cachedCapability = cap;
}

export function resetWebGL2CapabilityCacheForTest(): void {
  cachedCapability = null;
}

export function probeWebGL2Capability(): WebGL2Capability {
  if (cachedCapability !== null) {
    return cachedCapability;
  }
  if (typeof document === "undefined") {
    return { available: false, software: false, renderer: "no-document" };
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!gl) return (cachedCapability = { available: false, software: false, renderer: "unavailable" });
    return (cachedCapability = inspectWebGL2Context(gl));
  } catch (err) {
    return (cachedCapability = {
      available: false,
      software: false,
      renderer: err instanceof Error ? err.message : String(err)
    });
  } finally {
    try {
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      // Ignore loseContext failures on mock/headless contexts.
    }
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function resolveRenderMode(options: FallbackProbeOptions = {}): LiquidGlassRenderMode {
  const staticMode = resolveStaticA11yMode();
  if (staticMode) return staticMode;
  const cap = (options.probeWebGL2 ?? probeWebGL2Capability)();
  if (!cap.available || cap.software) {
    warnLiquidGlass("webgl2 unavailable, fallback css", { renderer: cap.renderer });
    return "css-fallback";
  }
  return "webgl2";
}

export function applyFallbackAttribute(host: HTMLElement, mode: LiquidGlassRenderMode): void {
  if (mode === "webgl2") {
    host.removeAttribute("data-glass-fallback");
  } else if (mode === "css-fallback") {
    host.setAttribute("data-glass-fallback", "css");
  } else {
    host.setAttribute("data-glass-fallback", mode);
  }
}

export function watchA11yFallbackPreferences(
  onChange: (mode: LiquidGlassRenderMode) => void,
  signal: AbortSignal,
  options: FallbackProbeOptions = {}
): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const queries = ["(forced-colors: active)", "(prefers-reduced-transparency: reduce)"];
  for (const query of queries) {
    const mql = window.matchMedia(query);
    if (typeof mql.addEventListener !== "function") continue;
    mql.addEventListener(
      "change",
      () => {
        if (signal.aborted) return;
        const staticMode = resolveStaticA11yMode();
        onChange(staticMode ?? (options.probeWebGL2 ? resolveRenderMode(options) : "webgl2"));
      },
      { signal }
    );
  }
}
