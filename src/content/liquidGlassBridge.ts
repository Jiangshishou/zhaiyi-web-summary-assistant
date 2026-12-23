import type { LiquidGlassController, LiquidGlassGlobalApi, LiquidGlassTheme } from "../liquid-glass/contract";
import type { EnsureLiquidGlassResponse, RuntimeRequest } from "../shared/messages";

export interface LiquidGlassSyncParams {
  theme: LiquidGlassTheme;
  isOpen: boolean;
  hasTargetControls: boolean;
}

export type LiquidGlassSyncFailureReason =
  | "sw-outdated"
  | "unsupported-url"
  | "missing-tab"
  | "inject-failed"
  | "context-invalidated"
  | "sw-wakeup-failed"
  | "runtime-unavailable"
  | "missing-panel"
  | "mount-failed";

export interface LiquidGlassBridgeOptions {
  onFailure?: (reason: LiquidGlassSyncFailureReason) => void;
}

interface EnsureRuntimeResult {
  api: LiquidGlassGlobalApi | null;
  reason?: LiquidGlassSyncFailureReason;
}

const SW_RETRY_DELAY_MS = 500;
const LOG_PREFIX = "[YouMind] liquid-controls:";
const CONTEXT_INVALIDATED_RE = /extension context invalidated/i;
let inflight: Promise<EnsureRuntimeResult> | null = null;

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const delay = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const warn = (reason: string, data?: Record<string, unknown>): void => {
  console.warn(`${LOG_PREFIX} ${reason}`, data);
};

function getExtensionVersion(): string {
  try {
    return typeof chrome !== "undefined" && typeof chrome.runtime?.getManifest === "function"
      ? chrome.runtime.getManifest().version ?? ""
      : "";
  } catch (e) {
    warn("manifest version unavailable", { error: errMsg(e) });
    return "";
  }
}

function ensureLiquidGlassRuntimeDetailed(expectedVersion?: string): Promise<EnsureRuntimeResult> {
  const version = expectedVersion ?? getExtensionVersion();
  const existing = globalThis.__youmindLiquidGlass;
  if (existing && (!version || existing.version === version)) return Promise.resolve({ api: existing });
  if (inflight) return inflight;

  const task = (async (): Promise<EnsureRuntimeResult> => {
    const previous = globalThis.__youmindLiquidGlass;
    if (previous && version && previous.version !== version) {
      try { previous.dispose(); }
      catch (e) { warn("dispose stale failed", { error: errMsg(e) }); }
    }
    if (typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function") {
      warn("runtime unavailable", { reason: "runtime-unavailable" });
      return { api: null, reason: "runtime-unavailable" };
    }
    const req: Extract<RuntimeRequest, { type: "YM_ENSURE_LIQUID_GLASS" }> = { type: "YM_ENSURE_LIQUID_GLASS" };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res: unknown = await chrome.runtime.sendMessage(req);
        if (isObj(res) && res.ok === true) {
          const loaded = globalThis.__youmindLiquidGlass;
          if (loaded && (!version || loaded.version === version)) return { api: loaded };
          warn("runtime missing after inject", { expectedVersion: version, actualVersion: loaded?.version });
          return { api: null, reason: "inject-failed" };
        }
        if (isObj(res) && res.ok === false) {
          const fail = res as Exclude<EnsureLiquidGlassResponse, { ok: true }>;
          const label = fail.reason === "unsupported-url" ? "unsupported url" : fail.reason === "missing-tab" ? "missing tab id" : "inject failed";
          warn(label, fail.error ? { reason: fail.reason, error: fail.error } : { reason: fail.reason });
          return { api: null, reason: fail.reason };
        }
        if (isObj(res) && typeof res.error === "string") {
          warn("inject failed", { reason: "inject-failed", error: res.error });
          return { api: null, reason: "inject-failed" };
        }
        if (attempt === 0) { await delay(SW_RETRY_DELAY_MS); continue; }
        warn("sw outdated", { attempt: 2, reason: "sw-outdated" });
        return { api: null, reason: "sw-outdated" };
      } catch (e) {
        const msg = errMsg(e);
        if (CONTEXT_INVALIDATED_RE.test(msg)) {
          warn("context invalidated", { error: msg });
          return { api: null, reason: "context-invalidated" };
        }
        if (attempt === 0) { await delay(SW_RETRY_DELAY_MS); continue; }
        warn("sw wakeup failed", { attempt: 2, error: msg });
        return { api: null, reason: "sw-wakeup-failed" };
      }
    }
    return { api: null, reason: "sw-wakeup-failed" };
  })().finally(() => {
    inflight = null;
  });

  inflight = task;
  return task;
}

export function ensureLiquidGlassRuntime(expectedVersion?: string): Promise<LiquidGlassGlobalApi | null> {
  return ensureLiquidGlassRuntimeDetailed(expectedVersion).then((r) => r.api);
}

export class LiquidGlassBridge {
  private readonly shadowRoot: ShadowRoot;
  private readonly host: HTMLElement;
  private readonly onFailure?: (reason: LiquidGlassSyncFailureReason) => void;
  private controller?: LiquidGlassController;
  private mountedVersion?: string;
  private syncEpoch = 0;
  private latestParams?: LiquidGlassSyncParams;
  private mountInFlight?: Promise<boolean>;
  private lastFailureReason?: LiquidGlassSyncFailureReason;
  private fallback = false;
  private pageHideBound = false;
  private readonly onPageHide = () => { this.dispose(); };

  constructor(shadowRoot: ShadowRoot, host: HTMLElement, options?: LiquidGlassBridgeOptions) {
    this.shadowRoot = shadowRoot;
    this.host = host;
    this.onFailure = options?.onFailure;
  }

  isFallback(): boolean { return this.fallback; }
  isMounted(): boolean { return Boolean(this.controller); }
  getLastFailureReason(): LiquidGlassSyncFailureReason | undefined { return this.lastFailureReason; }

  sync(params: LiquidGlassSyncParams): Promise<boolean> {
    if (!params.isOpen) {
      this.latestParams = undefined;
      this.dispose();
      return Promise.resolve(false);
    }
    if (!params.hasTargetControls) {
      this.latestParams = { ...params };
      if (this.controller) {
        this.controller.update({ theme: params.theme });
        this.controller.syncControls?.();
      }
      return Promise.resolve(false);
    }
    this.latestParams = { ...params };
    if (!this.hasPanel()) {
      this.lastFailureReason = "missing-panel";
      this.onFailure?.("missing-panel");
      return Promise.resolve(false);
    }
    const expectedVersion = getExtensionVersion();
    const currentApi = globalThis.__youmindLiquidGlass;
    if (this.controller && currentApi && (!expectedVersion || (this.mountedVersion === expectedVersion && currentApi.version === expectedVersion))) {
      this.controller.update({ theme: params.theme });
      this.controller.syncControls?.();
      this.fallback = false;
      this.lastFailureReason = undefined;
      return Promise.resolve(true);
    }
    if (this.mountInFlight) return this.mountInFlight;

    const epoch = ++this.syncEpoch;
    if (this.controller) this.disposeControllerOnly();
    const task = (async (): Promise<boolean> => {
      const result = await ensureLiquidGlassRuntimeDetailed(expectedVersion);
      if (epoch !== this.syncEpoch || !this.latestParams || !this.latestParams.isOpen || !this.latestParams.hasTargetControls) {
        return false;
      }
      if (!result.api) {
        this.lastFailureReason = result.reason;
        this.enterFallback();
        if (result.reason) this.onFailure?.(result.reason);
        return false;
      }
      if (!this.hasPanel()) {
        this.lastFailureReason = "missing-panel";
        this.onFailure?.("missing-panel");
        return false;
      }
      if (this.controller) this.disposeControllerOnly();
      const finalParams = this.latestParams;
      try {
        const ctrl = result.api.mount(this.shadowRoot, this.host, {
          theme: finalParams.theme
        });
        if (epoch !== this.syncEpoch) {
          try { ctrl.dispose(); } catch (e) { warn("dispose stale failed", { error: errMsg(e) }); }
          return false;
        }
        this.controller = ctrl;
        this.mountedVersion = result.api.version;
        this.fallback = false;
        this.lastFailureReason = undefined;
        if (this.latestParams && this.latestParams.theme !== finalParams.theme) {
          ctrl.update({ theme: this.latestParams.theme });
        }
        ctrl.syncControls?.();
        if (!this.pageHideBound) {
          window.addEventListener("pagehide", this.onPageHide);
          this.pageHideBound = true;
        }
        return true;
      } catch (e) {
        warn("mount failed", { error: errMsg(e) });
        this.lastFailureReason = "mount-failed";
        this.enterFallback();
        this.onFailure?.("mount-failed");
        return false;
      }
    })().finally(() => {
      if (this.mountInFlight === task) this.mountInFlight = undefined;
    });
    this.mountInFlight = task;
    return task;
  }

  syncControls(): void {
    this.controller?.syncControls?.();
  }

  dispose(): void {
    this.syncEpoch += 1;
    this.latestParams = undefined;
    this.mountInFlight = undefined;
    this.fallback = false;
    this.lastFailureReason = undefined;
    this.disposeControllerOnly();
  }

  private hasPanel(): boolean {
    if (this.shadowRoot.querySelector(".panel")) return true;
    warn("unsupported page", { reason: "missing-panel" });
    this.enterFallback();
    return false;
  }

  private enterFallback(): void {
    this.disposeControllerOnly();
    this.fallback = true;
  }

  private disposeControllerOnly(): void {
    if (this.pageHideBound) {
      window.removeEventListener("pagehide", this.onPageHide);
      this.pageHideBound = false;
    }
    const ctrl = this.controller;
    this.controller = undefined;
    this.mountedVersion = undefined;
    if (!ctrl) return;
    try { ctrl.dispose(); }
    catch (e) { warn("dispose failed", { error: errMsg(e) }); }
  }
}
