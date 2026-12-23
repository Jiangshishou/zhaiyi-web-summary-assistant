import type { LiquidGlassController, LiquidGlassGlobalApi } from "./contract";
import { createLiquidControlsController } from "./controlsController";

const VERSION =
  typeof chrome !== "undefined" && typeof chrome.runtime?.getManifest === "function"
    ? chrome.runtime.getManifest().version
    : "0.0";

let activeController: LiquidGlassController | undefined;

const api: LiquidGlassGlobalApi = {
  version: VERSION,
  mount(shadowRoot, host, options = {}) {
    activeController?.dispose();
    const ctrl = createLiquidControlsController(shadowRoot, host, options);
    activeController = ctrl;
    const origDispose = ctrl.dispose.bind(ctrl);
    ctrl.dispose = () => {
      origDispose();
      if (activeController === ctrl) activeController = undefined;
    };
    return ctrl;
  },
  update(options) {
    activeController?.update(options);
  },
  syncControls() {
    activeController?.syncControls?.();
  },
  getMetrics() {
    return activeController?.getMetrics ? activeController.getMetrics() : null;
  },
  dispose() {
    activeController?.dispose();
  }
};

const previous = globalThis.__youmindLiquidGlass;
if (previous?.version === VERSION) globalThis.__youmindLiquidGlass = previous;
else {
  previous?.dispose();
  globalThis.__youmindLiquidGlass = api;
}
