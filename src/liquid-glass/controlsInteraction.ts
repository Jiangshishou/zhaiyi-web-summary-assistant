import type { LiquidGlassTheme } from "./contract";
import { isReducedMotionPreferred, warnContextLostFallback, warnLiquidGlass } from "./fallback";
import { OpticalControlRuntimePool } from "./runtimePool";
import { isPipelineInFlight, kickPrewarmNow, onPipelineReady } from "./shaderPrewarm";
import { createGlassCanvas, LIQUID_GLASS_CANVAS_ATTR } from "./shadowAdapter";
import { drawTrack, scaleOptics } from "./upstream/controls/glass/draw";
import {
  lerp,
  PRESS,
  pressedLens,
  saturate,
  sliderOptics,
  stepSpring as stepControlSpring,
  type LensState,
  type Spring as ControlSpring
} from "./upstream/controls/glass/physics";
import type { GlassRuntime, GlassViewSpec } from "./upstream/controls/glass/runtime";
import { drawAround, resetSnapshotCache } from "./upstream/dom-snapshot";
import {
  clamp,
  createScopedGlassEngine,
  SPRINGS,
  stepSpring,
  surfaceColorOf,
  type GlassEngine,
  type GlassLens,
  type GlassView,
  type Rgb,
  type Spring
} from "./upstream/engine";

/** Exact 5 target controls whitelist. */
export const ALLOWED_SEGMENTED_NAMES = [
  "themeMode",
  "summaryOutputCompressionMode",
  "subtitleTranslationTarget"
] as const;

export const DEFAULT_SETTLE_DELAY_MS = 120;
const THINKING_PENDING_MS = 400;
const SW_TRACK = { w: 137, h: 60 };
const SW_MARGIN = { x: 60, top: 50, bottom: 130 };
const SW_FLICK = { speed: 0.11, window: 80 };
const SW_LENS_SCALE = 1.55;
const SW_REFRACTION = 26;
const SW_BOUNCE = 0.3;
const SW_ACTIVE_ATTR = "data-glass-switch-active";
const SW_SETTLING_ATTR = "data-glass-switch-settling";
const SW_SETTLE_ATTR_FALLBACK_MS = 64;

const LENS_UNITS = 80;
const LENS_OPTICS = (LENS_UNITS * 1.35) / 120;
const LENS_TRAVEL_W = 0.12;
const LENS_TRAVEL_H = 0.35;
const LENS_HOLD_MS = 100;
const LENS_GRACE_MS = 80;
const DARK_LENS_TUNE = { rim: 1.85, rimWidth: 1.25, fresnel: 3.8, reflection: 1.75, inner: 0.65, caustic: 1.5, saturation: 1.15 };

export interface ControlsInteractionOptions {
  shadowRoot: ShadowRoot;
  host: HTMLElement;
  getScopeRoot: () => HTMLElement;
  getTheme: () => LiquidGlassTheme;
  canActivateWebGL2: () => boolean;
  onPermanentFallback?: (reason: string) => void;
  settleDelayMs?: number;
  restoreTimeoutMs?: number;
  controlRuntimeFactory?: () => GlassRuntime | null;
}

interface BoundControl {
  kind: "switch" | "segmented";
  hasActiveCanvas: () => boolean;
  refreshTheme: () => void;
  deactivateImmediate: () => void;
  dispose: () => void;
}

interface Target {
  kind: "switch" | "segmented";
  host: HTMLElement;
  semanticEl?: HTMLElement;
}

type LensBox = { x: number; y: number; w: number; h: number; r: number | null };

const isVisibleCss = (c: string): boolean =>
  Boolean(c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c) && !/\/\s*0\)$/.test(c));

const parseUnit = (raw: string, max: number): number =>
  raw.endsWith("%") ? clamp(parseFloat(raw) / 100) : clamp(parseFloat(raw) / max);

function parseColor(
  css: string,
  fallback: [number, number, number, number] = [1, 1, 1, 1]
): [number, number, number, number] {
  const s = css.trim();
  if (s.startsWith("#")) {
    const clean = s.slice(1);
    const full = clean.length === 3 ? clean.replace(/./g, "$&$&") : clean;
    const n = parseInt(full.slice(0, 6), 16);
    if (Number.isFinite(n)) {
      return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
        full.length >= 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1
      ];
    }
  }
  const cs = /^color\(\s*srgb\s+([-+]?[\d.]+(?:e[-+]?\d+)?%?)\s+([-+]?[\d.]+(?:e[-+]?\d+)?%?)\s+([-+]?[\d.]+(?:e[-+]?\d+)?%?)(?:\s*\/\s*([-+]?[\d.]+(?:e[-+]?\d+)?%?))?\s*\)$/i.exec(s);
  if (cs) {
    return [
      parseUnit(cs[1], 1),
      parseUnit(cs[2], 1),
      parseUnit(cs[3], 1),
      cs[4] !== undefined ? parseUnit(cs[4], 1) : 1
    ];
  }
  const m = /rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i.exec(s);
  return m
    ? [parseUnit(m[1], 255), parseUnit(m[2], 255), parseUnit(m[3], 255), m[4] !== undefined ? parseUnit(m[4], 1) : 1]
    : fallback;
}

function lum(c: readonly number[]): number {
  const ch = [c[0] ?? 1, c[1] ?? 1, c[2] ?? 1].map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

const isDisabledEl = (el: Element | null | undefined): boolean =>
  Boolean(
    el &&
      (el.matches(":disabled, [disabled], [aria-disabled='true'], [data-disabled]") ||
        ((el instanceof HTMLInputElement || el instanceof HTMLButtonElement) && el.disabled))
  );

function cornerOf(el: Element, w: number, h: number): number {
  const v = getComputedStyle(el).borderTopLeftRadius || "0";
  return v.endsWith("%") ? (Math.min(w, h) * parseFloat(v)) / 100 : parseFloat(v) || 0;
}

const PTR_EVENTS = ["pointermove", "pointerup", "pointercancel"] as const;
const togglePtr = (on: boolean, move: (e: PointerEvent) => void, up: (e: PointerEvent) => void): void => {
  const fn = on ? addEventListener : removeEventListener;
  fn(PTR_EVENTS[0], move as EventListener);
  fn(PTR_EVENTS[1], up as EventListener);
  fn(PTR_EVENTS[2], up as EventListener);
};

function clearCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
  canvas.remove();
}

function paintTextOptions(
  back: CanvasRenderingContext2D,
  front: CanvasRenderingContext2D,
  root: HTMLElement,
  selectedColor: string,
  through: (own: string) => string
): void {
  const o = root.getBoundingClientRect();
  const walk = (el: Element): void => {
    if (
      el instanceof HTMLCanvasElement ||
      el.hasAttribute(LIQUID_GLASS_CANVAS_ATTR) ||
      el.classList.contains("panel-segmented-indicator")
    ) return;
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (st.display !== "contents" && r.width > 1 && r.height > 1) {
      const radius = Math.min(parseFloat(st.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
      const x = r.left - o.left;
      const y = r.top - o.top;
      if (isVisibleCss(st.backgroundColor)) {
        back.beginPath();
        back.roundRect(x, y, r.width, r.height, radius);
        back.fillStyle = st.backgroundColor;
        back.fill();
      }
      const bw = parseFloat(st.borderTopWidth) || 0;
      if (bw > 0 && st.borderTopStyle !== "none" && isVisibleCss(st.borderTopColor)) {
        back.beginPath();
        back.roundRect(x + bw / 2, y + bw / 2, r.width - bw, r.height - bw, Math.max(0, radius - bw / 2));
        back.lineWidth = bw;
        back.strokeStyle = st.borderTopColor;
        back.stroke();
      }
    }
    for (const n of el.childNodes) {
      if (n instanceof Element) {
        walk(n);
      } else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim() && typeof document.createRange === "function") {
        const range = document.createRange();
        if (typeof range.getBoundingClientRect !== "function") continue;
        range.selectNodeContents(n);
        const m = range.getBoundingClientRect();
        if (m.width < 1) continue;
        const text = n.textContent.trim();
        const font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
        const ls = st.letterSpacing === "normal" ? "0px" : st.letterSpacing;
        for (const [ctx, color] of [[back, through(st.color)], [front, selectedColor]] as const) {
          ctx.font = font;
          if ("letterSpacing" in ctx) ctx.letterSpacing = ls;
          ctx.textAlign = "left";
          ctx.textBaseline = "alphabetic";
          const mt = ctx.measureText(text);
          ctx.fillStyle = color;
          ctx.fillText(
            text,
            m.left - o.left,
            m.top - o.top + (m.height - mt.fontBoundingBoxAscent - mt.fontBoundingBoxDescent) / 2 + mt.fontBoundingBoxAscent
          );
        }
      }
    }
  };
  walk(root);
}

/** Lazy refcounted GlassEngine pool for the 3 segmented controls (0 GPU while idle). */
class SegmentedPool {
  private readonly opts: ControlsInteractionOptions;
  private readonly views = new Set<GlassView>();
  private readonly onLoss: (reason: string) => void;
  private engine: GlassEngine | null = null;

  constructor(opts: ControlsInteractionOptions, onLoss: (reason: string) => void) {
    this.opts = opts;
    this.onLoss = onLoss;
  }

  hasEngine(): boolean {
    return this.engine !== null && !this.engine.isDisposed();
  }

  acquire(view: GlassView): GlassEngine | null {
    if (!this.engine || this.engine.isDisposed()) {
      this.engine = createScopedGlassEngine({
        shadowRoot: this.opts.shadowRoot,
        scopeRoot: this.opts.getScopeRoot(),
        themeRoot: this.opts.host,
        getTheme: this.opts.getTheme,
        restoreTimeoutMs: this.opts.restoreTimeoutMs,
        onPermanentFallback: ({ lossCount, reason }) => {
          this.engine = null;
          this.views.clear();
          resetSnapshotCache();
          warnContextLostFallback(lossCount, reason);
          this.onLoss(reason);
        }
      });
      if (!this.engine) {
        warnLiquidGlass("segmented engine init failed");
        return null;
      }
    }
    if (!this.views.has(view)) {
      this.views.add(view);
      this.engine.add(view);
    }
    return this.engine;
  }

  release(view: GlassView): void {
    if (this.views.delete(view) && this.engine) this.engine.remove(view);
    if (this.views.size === 0) this.dispose();
  }

  invalidateColors(): void {
    this.engine?.invalidateColors();
  }

  dispose(): void {
    this.views.clear();
    const eng = this.engine;
    this.engine = null;
    if (eng) {
      eng.dispose();
      resetSnapshotCache();
    }
  }
}

export class LiquidControlsInteractionManager {
  private readonly opts: ControlsInteractionOptions;
  private readonly settleMs: number;
  private readonly switchPool: OpticalControlRuntimePool;
  private readonly segPool: SegmentedPool;
  private readonly entries = new Map<HTMLElement, BoundControl>();
  private readonly obs: Array<{ mo: MutationObserver; el: Node | null }> = [];
  private disposed = false;
  private syncing = false;

  constructor(options: ControlsInteractionOptions) {
    this.opts = options;
    this.settleMs = options.settleDelayMs ?? DEFAULT_SETTLE_DELAY_MS;
    this.switchPool = new OpticalControlRuntimePool({
      shadowRoot: options.shadowRoot,
      scopeRoot: options.getScopeRoot(),
      themeRoot: options.host,
      getTheme: options.getTheme,
      canUseWebGL2: options.canActivateWebGL2,
      runtimeFactory: options.controlRuntimeFactory
    });
    this.segPool = new SegmentedPool(options, (reason) => {
      this.deactivateAll();
      this.opts.onPermanentFallback?.(reason);
    });
    if (typeof MutationObserver === "function") {
      const onMut: MutationCallback = (muts) => {
        if (this.disposed || this.syncing) return;
        const hit = muts.some((m) =>
          [...m.addedNodes, ...m.removedNodes].some((n) => !(n instanceof Element && n.hasAttribute(LIQUID_GLASS_CANVAS_ATTR)))
        );
        if (hit) this.sync();
      };
      for (let i = 0; i < 4; i += 1) {
        const mo = new MutationObserver(onMut);
        const el = i === 0 ? options.shadowRoot : null;
        if (el) mo.observe(el, { childList: true, subtree: false });
        this.obs.push({ mo, el });
      }
    }
  }

  get boundCount(): number { return this.entries.size; }
  get boundSwitches(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.kind === "switch") n += 1;
    return n;
  }
  get boundSegmented(): number { return this.entries.size - this.boundSwitches; }
  get activeCanvases(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.hasActiveCanvas()) n += 1;
    return n;
  }
  get activeContexts(): number {
    return (this.switchPool.hasActiveRuntime() ? 1 : 0) + (this.segPool.hasEngine() ? 1 : 0);
  }

  refreshTheme(): void {
    if (this.disposed) return;
    this.segPool.invalidateColors();
    for (const e of this.entries.values()) e.refreshTheme();
  }

  deactivateAll(): void {
    for (const e of this.entries.values()) e.deactivateImmediate();
    this.switchPool.releaseAll();
    this.segPool.dispose();
  }

  resetDegraded(): void {
    this.switchPool.resetDegraded();
  }

  sync(): void {
    if (this.disposed || this.syncing) return;
    this.syncing = true;
    try {
      const desired = this.collectTargets();
      const set = new Set(desired.map((t) => t.host));
      for (const [host, entry] of [...this.entries]) {
        if (!set.has(host) || !host.isConnected) {
          entry.dispose();
          this.entries.delete(host);
        }
      }
      for (const t of desired) {
        if (!this.entries.has(t.host)) {
          this.entries.set(t.host, t.kind === "switch" ? this.bindSwitch(t) : this.bindSegmented(t));
        }
      }
      if (this.obs.length === 4) {
        const panel = this.opts.shadowRoot.querySelector(".panel");
        const topbar = panel?.querySelector(".topbar") ?? null;
        const nodes: Array<Node | null> = [panel, topbar, topbar?.querySelector(".thinking-slot") ?? null];
        nodes.forEach((node, i) => {
          const slot = this.obs[i + 1];
          if (slot.el !== node) {
            slot.mo.disconnect();
            slot.el = node;
            if (node) slot.mo.observe(node, { childList: true, subtree: false });
          }
        });
      }
    } finally {
      this.syncing = false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.obs) { slot.mo.disconnect(); slot.el = null; }
    this.obs.length = 0;
    for (const e of [...this.entries.values()]) e.dispose();
    this.entries.clear();
    this.switchPool.dispose();
    this.segPool.dispose();
  }

  private collectTargets(): Target[] {
    const root = this.opts.shadowRoot;
    const out: Target[] = [];
    for (const label of root.querySelectorAll<HTMLElement>("label.panel-switch")) {
      const track = label.querySelector<HTMLElement>(".switch-control");
      const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (track && input) out.push({ kind: "switch", host: track, semanticEl: input });
    }
    for (const toggle of root.querySelectorAll<HTMLElement>('.thinking-toggle[data-action="thinking-toggle"]')) {
      const track = toggle.querySelector<HTMLElement>(".thinking-track");
      if (track) out.push({ kind: "switch", host: track, semanticEl: toggle });
    }
    for (const name of ALLOWED_SEGMENTED_NAMES) {
      const seg = root.querySelector<HTMLElement>(`.panel-segmented[data-panel-segmented="${name}"]`);
      if (seg) out.push({ kind: "segmented", host: seg });
    }
    return out;
  }

  private bindSwitch(target: Target): BoundControl {
    const { host } = target;
    const sem = target.semanticEl!;
    const isInput = sem instanceof HTMLInputElement;
    const isThinking = host.classList.contains("thinking-track");
    const listenEl = isInput ? (sem.closest("label") ?? sem) : sem;
    const readChecked = () => (isInput ? sem.checked : sem.getAttribute("aria-checked") === "true");
    const disabled = () => isDisabledEl(sem) || isDisabledEl(host);

    let pending: boolean | null = null;
    let pendingTid = 0;
    let settleTid = 0;
    let settleAttrRaf = 0;
    let settleAttrTid = 0;
    let suppressClick = false;
    let syntheticClick = false;
    let handle: ReturnType<OpticalControlRuntimePool["attach"]> | null = null;
    let drag: { id: number; startX: number; startPos: number; moved: boolean; trail: Array<{ x: number; t: number }> } | null = null;
    let unsubPrewarm: (() => void) | null = null;
    let domFollow = false;
    const clearPrewarmSub = () => { unsubPrewarm?.(); unsubPrewarm = null; };
    const sim = { pos: { x: readChecked() ? 1 : 0, v: 0 } as ControlSpring, press: { x: 0, v: 0 } as ControlSpring, pressed: false, dragPos: null as number | null };
    const goalChecked = () => (pending !== null ? pending : readChecked());
    const clearPending = () => { if (pendingTid) { clearTimeout(pendingTid); pendingTid = 0; } pending = null; };
    const clearSettle = () => { if (settleTid) { clearTimeout(settleTid); settleTid = 0; } };
    const clearSettlingAttr = () => {
      if (settleAttrRaf) { cancelAnimationFrame(settleAttrRaf); settleAttrRaf = 0; }
      if (settleAttrTid) { clearTimeout(settleAttrTid); settleAttrTid = 0; }
      host.removeAttribute(SW_SETTLING_ATTR);
    };
    const setPending = (next: boolean) => {
      clearPending();
      pending = next;
      pendingTid = window.setTimeout(() => { pendingTid = 0; pending = null; wake(); }, THINKING_PENDING_MS);
    };

    const deactivateImmediate = () => {
      clearPrewarmSub();
      domFollow = false;
      clearSettle();
      clearPending();
      drag = null;
      sim.pressed = false;
      sim.dragPos = null;
      sim.press = { x: 0, v: 0 };
      sim.pos = { x: readChecked() ? 1 : 0, v: 0 };
      const prev = handle;
      handle = null;
      const wasActive = host.hasAttribute(SW_ACTIVE_ATTR);
      if (wasActive) {
        clearSettlingAttr();
        host.setAttribute(SW_SETTLING_ATTR, "true");
        host.removeAttribute(SW_ACTIVE_ATTR);
        void host.offsetWidth;
        prev?.dispose();
        settleAttrRaf = requestAnimationFrame(clearSettlingAttr);
        settleAttrTid = window.setTimeout(clearSettlingAttr, SW_SETTLE_ATTR_FALLBACK_MS);
      } else {
        host.removeAttribute(SW_ACTIVE_ATTR);
        prev?.dispose();
      }
    };
    const scheduleSettle = () => {
      if (settleTid || !handle || sim.pressed || sim.dragPos !== null || pending !== null) return;
      settleTid = window.setTimeout(() => {
        settleTid = 0;
        if (!sim.pressed && sim.dragPos === null && pending === null) deactivateImmediate();
      }, this.settleMs);
    };
    const wake = () => { clearSettle(); handle?.update(); };
    const localX = (e: PointerEvent) => e.clientX - host.getBoundingClientRect().left;
    const metrics = () => {
      const tw = host.offsetWidth || (isThinking ? 36 : 56);
      const th = host.offsetHeight || (isThinking ? 16 : 25);
      const u = th / SW_TRACK.h;
      const padPx = isThinking ? 1.5 : 2;
      const knobWPx = isThinking ? 21 : 33;
      const knobHPx = isThinking ? 13 : 21;
      const travelPx = Math.max(1, tw - knobWPx - padPx * 2);
      return { tw, th, u, pad: padPx / u, knobW: knobWPx / u, knobH: knobHPx / u, travel: travelPx / u, travelPx };
    };

    const spec = (): GlassViewSpec => {
      const m = metrics();
      const { tw, th, u } = m;
      const knob = { w: m.knobW, h: m.knobH };
      return {
        width: tw + SW_MARGIN.x * 2 * u,
        height: (SW_TRACK.h + SW_MARGIN.top + SW_MARGIN.bottom) * u,
        left: -SW_MARGIN.x * u,
        top: -SW_MARGIN.top * u,
        unit: u,
        cursorLight: true,
        step(dt, reduced) {
          const g = sim.dragPos ?? (goalChecked() ? 1 : 0);
          if (reduced) { deactivateImmediate(); return false; }
          const travelling = sim.dragPos === null && Math.abs(sim.pos.x - g) > 0.08;
          const a = sim.dragPos !== null
            ? stepControlSpring(sim.pos, g, 40, 1, dt)
            : stepControlSpring(sim.pos, g, 15, 1 - SW_BOUNCE, dt);
          const b = stepControlSpring(sim.press, !disabled() && (sim.pressed || travelling) ? 1 : 0, PRESS.omega, PRESS.zeta, dt);
          if (!a && !b && !sim.pressed && sim.dragPos === null && pending === null) scheduleSettle();
          return a || b;
        },
        draw(bg, _fg, _tok, theme): LensState {
          if (handle && host.getAttribute(SW_ACTIVE_ATTR) !== "true") host.setAttribute(SW_ACTIVE_ATTR, "true");
          drawTrack(bg, {
            x: SW_MARGIN.x * u,
            y: (SW_MARGIN.top + SW_TRACK.h / 2) * u,
            length: tw,
            height: th,
            fillEnd: SW_MARGIN.x * u + tw,
            track: theme === "light" ? "rgba(120, 120, 128, 0.28)" : "rgba(120, 120, 128, 0.36)",
            accent: "#34C759",
            fillOpacity: saturate(sim.pos.x)
          });
          const o = { ...scaleOptics(sliderOptics, (knob.h * SW_LENS_SCALE) / 120), refraction: SW_REFRACTION, cornerRadius: 999 };
          return {
            ...pressedLens(sim.press.x, knob, { w: knob.w * SW_LENS_SCALE, h: knob.h * SW_LENS_SCALE }, 1, o),
            x: SW_MARGIN.x + m.pad + knob.w / 2 + sim.pos.x * m.travel,
            y: SW_MARGIN.top + SW_TRACK.h / 2,
            stretchX: 1, stretchY: 1, shiftX: 0,
            frostCenter: "#ffffff", frostEdge: "#e9ebef"
          };
        }
      };
    };

    const ensureActive = (): boolean => {
      clearSettle();
      clearSettlingAttr();
      if (handle) return true;
      if (disabled() || isReducedMotionPreferred() || !this.opts.canActivateWebGL2()) return false;
      sim.pos = { x: goalChecked() ? 1 : 0, v: 0 };
      const h = this.switchPool.attach({ kind: "switch", host, spec });
      if (!h.canvas) { h.dispose(); return false; }
      h.canvas.style.zIndex = "2";
      handle = h;
      return true;
    };

    const ac = new AbortController();
    const onMove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (e.pointerType === "mouse" && e.buttons === 0) { onUp(e); return; }
      const x = localX(e);
      drag.trail.push({ x, t: e.timeStamp });
      while (drag.trail.length > 2 && e.timeStamp - drag.trail[0].t > SW_FLICK.window) drag.trail.shift();
      const dx = x - drag.startX;
      if (!drag.moved && Math.abs(dx) < 3) return;
      drag.moved = true;
      sim.dragPos = saturate(drag.startPos + dx / metrics().travelPx);
      wake();
    };
    const detach = () => togglePtr(false, onMove, onUp);
    const onUp = (e: PointerEvent) => {
      if (drag && e.pointerId !== drag.id) return;
      clearPrewarmSub();
      domFollow = false;
      const d = drag;
      drag = null;
      detach();
      sim.pressed = false;
      if (d && e.type !== "pointercancel" && d.moved) {
        const first = d.trail[0];
        const span = e.timeStamp - first.t;
        const speed = span > 0 && span <= SW_FLICK.window * 2 ? (localX(e) - first.x) / span : 0;
        const next = Math.abs(speed) >= SW_FLICK.speed ? speed > 0 : (sim.dragPos ?? 0) > 0.5;
        if (readChecked() !== next && !disabled()) {
          if (isInput) {
            sem.checked = next;
            sem.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
          } else {
            syntheticClick = true;
            setPending(next);
            sem.click();
            syntheticClick = false;
          }
        }
        suppressClick = true;
        window.setTimeout(() => { suppressClick = false; }, 0);
      }
      sim.dragPos = null;
      wake();
    };
    const onDown = (e: PointerEvent) => {
      if (disabled() || e.button !== 0 || drag) return;
      kickPrewarmNow();
      const waiting = isPipelineInFlight("runtime");
      if (waiting ? (isReducedMotionPreferred() || !this.opts.canActivateWebGL2()) : !ensureActive()) return;
      try { host.setPointerCapture(e.pointerId); }
      catch (err) { warnLiquidGlass("switch pointer capture unavailable", { error: err instanceof Error ? err.message : String(err) }); }
      sim.pressed = true;
      const x = localX(e);
      drag = { id: e.pointerId, startX: x, startPos: goalChecked() ? 1 : 0, moved: false, trail: [{ x, t: e.timeStamp }] };
      togglePtr(true, onMove, onUp);
      if (!waiting) { wake(); return; }
      domFollow = true;
      clearPrewarmSub();
      unsubPrewarm = onPipelineReady("runtime", () => {
        unsubPrewarm = null;
        if (!domFollow) return;
        domFollow = false;
        if ((sim.pressed || drag) && ensureActive()) {
          if (sim.dragPos !== null) sim.pos = { x: sim.dragPos, v: 0 };
          wake();
        }
      });
    };

    listenEl.addEventListener("pointerdown", onDown, { signal: ac.signal });
    listenEl.addEventListener("click", (e) => {
      if (syntheticClick) return;
      if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
      if (disabled()) return;
      if (!handle && isPipelineInFlight("runtime")) return;
      const was = readChecked();
      if (!ensureActive()) return;
      if (!isInput) setPending(!was);
      wake();
    }, { capture: true, signal: ac.signal });
    if (isInput) sem.addEventListener("change", () => { if (!handle && isPipelineInFlight("runtime")) return; if (handle || ensureActive()) wake(); }, { passive: true, signal: ac.signal });
    sem.addEventListener("blur", () => { sim.pressed = false; wake(); }, { passive: true, signal: ac.signal });

    let attrMo: MutationObserver | null = null;
    if (!isInput && typeof MutationObserver === "function") {
      attrMo = new MutationObserver(() => {
        if (pending !== null && readChecked() === pending) clearPending();
        if (handle) wake();
      });
      attrMo.observe(sem, { attributes: true, attributeFilter: ["aria-checked", "disabled", "aria-disabled"] });
    }

    return {
      kind: "switch",
      hasActiveCanvas: () => handle !== null,
      refreshTheme: () => handle?.update(),
      deactivateImmediate,
      dispose: () => { ac.abort(); detach(); attrMo?.disconnect(); deactivateImmediate(); clearSettlingAttr(); }
    };
  }

  private bindSegmented(target: Target): BoundControl {
    const { host } = target;
    let canvas: HTMLCanvasElement | null = null;
    let engine: GlassEngine | null = null;
    let targetBox: LensBox | null = null;
    let active = false;
    let pressed = false;
    let finger = -1;
    let dragX: number | null = null;
    let apart = false;
    let leaving = false;
    let holdTid = 0;
    let graceTid = 0;
    let settleTid = 0;
    let downX = 0;
    let moved = false;
    let wasTraveling = false;
    let unsubPrewarm: (() => void) | null = null;
    let domFollow = false;
    let domSaved: { el: HTMLElement; transform: string; width: string; transition: string } | null = null;
    let selectedColor = "#1f2024";
    let surface: Rgb = [1, 1, 1];
    let trackRgb: Rgb = [0.9, 0.9, 0.92];
    let colorRgb: Rgb = [1, 1, 1];

    const mx: Spring = { x: 0, v: 0 };
    const my: Spring = { x: 0, v: 0 };
    const mw: Spring = { x: 0, v: 0 };
    const mh: Spring = { x: 0, v: 0 };
    const mr: Spring = { x: 0, v: 0 };
    const press: Spring = { x: 0, v: 0 };
    const bud: Spring = { x: 1, v: 0 };
    const place = (b: LensBox) => {
      mx.x = b.x; my.x = b.y; mw.x = b.w; mh.x = b.h; mr.x = b.r ?? Math.min(b.w, b.h) / 2;
      mx.v = my.v = mw.v = mh.v = mr.v = 0;
    };
    const optionEls = () => [...host.querySelectorAll<HTMLElement>('[role="radio"]')];
    const activeItem = () => host.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:not(:disabled)');
    const boxOf = (el: HTMLElement, a: DOMRect) => {
      const b = el.getBoundingClientRect();
      const w = Math.max(8, b.width || el.offsetWidth || 44);
      const h = Math.max(8, b.height || el.offsetHeight || 28);
      return {
        el, w, h,
        x: b.width > 0 ? b.left - a.left - (host.clientLeft || 0) + (host.scrollLeft || 0) + w / 2 : el.offsetLeft + w / 2,
        y: b.height > 0 ? b.top - a.top - (host.clientTop || 0) + h / 2 : Math.max(h / 2, (a.height || h) / 2)
      };
    };
    const options = () => {
      const a = host.getBoundingClientRect();
      return optionEls().map((el) => boxOf(el, a));
    };
    const nearest = (x: number, list = options()) => {
      let best: (typeof list)[number] | null = null;
      let d = Infinity;
      for (const o of list) { const dd = Math.abs(o.x - x); if (dd < d) { d = dd; best = o; } }
      return best;
    };
    const clampTrack = (x: number) => {
      const all = options();
      if (!all.length) return null;
      const xs = all.map((o) => o.x);
      const cx = clamp(x, Math.min(...xs), Math.max(...xs));
      const near = nearest(cx, all);
      return near ? { cx, near } : null;
    };
    const measureColors = (forceColor = false): void => {
      const el = activeItem();
      const theme = this.opts.getTheme();
      const baseBg: [number, number, number] = theme === "light" ? [245 / 255, 245 / 255, 246 / 255] : [32 / 255, 29 / 255, 27 / 255];
      const surfCss = surfaceColorOf(host.parentElement, this.opts.host, this.opts.getTheme);
      const s = parseColor(surfCss === "white" ? "#f5f5f6" : surfCss === "black" ? "#201d1b" : surfCss, [...baseBg, 1]);
      surface = [lerp(baseBg[0], s[0], s[3]), lerp(baseBg[1], s[1], s[3]), lerp(baseBg[2], s[2], s[3])];
      const t = parseColor(getComputedStyle(host).backgroundColor, [baseBg[0], baseBg[1], baseBg[2], 0]);
      trackRgb = [lerp(surface[0], t[0], t[3]), lerp(surface[1], t[1], t[3]), lerp(surface[2], t[2], t[3])];
      const ind = host.querySelector<HTMLElement>(".panel-segmented-indicator");
      const fallbackInd: [number, number, number, number] = theme === "light" ? [1, 1, 1, 1] : [41 / 255, 37 / 255, 34 / 255, 1];
      const ic = ind && isVisibleCss(getComputedStyle(ind).backgroundColor)
        ? parseColor(getComputedStyle(ind).backgroundColor, fallbackInd)
        : fallbackInd;
      colorRgb = [ic[0], ic[1], ic[2]];
      if (el && (!active || forceColor)) selectedColor = getComputedStyle(el).color || (theme === "light" ? "#1f2024" : "#efeae4");
    };
    const measure = (forceColor = false): LensBox | null => {
      const el = activeItem();
      if (!el) return null;
      const { x, y, w, h } = boxOf(el, host.getBoundingClientRect());
      measureColors(forceColor);
      const ind = host.querySelector<HTMLElement>(".panel-segmented-indicator");
      const r = cornerOf(ind ?? el, w, h);
      return { x, y, w, h, r: r >= Math.min(w, h) / 2 - 0.5 ? null : r };
    };
    const contrast = (css: string) => {
      const fb: [number, number, number, number] = this.opts.getTheme() === "light" ? [31 / 255, 32 / 255, 36 / 255, 1] : [239 / 255, 234 / 255, 228 / 255, 1];
      const c = parseColor(css, fb);
      const a = lum([0, 1, 2].map((i) => lerp(trackRgb[i], c[i], c[3])));
      const b = lum(trackRgb);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const through = (own: string) => (contrast(selectedColor) >= contrast(own) ? selectedColor : own);
    const clearSettle = () => { if (settleTid) { clearTimeout(settleTid); settleTid = 0; } };
    const clearPrewarmSub = () => { unsubPrewarm?.(); unsubPrewarm = null; };
    const clearDomFollow = () => {
      domFollow = false;
      if (!domSaved) return;
      const { el, transform, width, transition } = domSaved;
      domSaved = null;
      el.style.transition = transition;
      el.style.transform = transform;
      el.style.width = width;
    };
    const applyDomFollow = (x: number) => {
      const ind = host.querySelector<HTMLElement>(".panel-segmented-indicator");
      const hit = ind && clampTrack(x);
      if (!ind || !hit) return;
      domSaved ??= { el: ind, transform: ind.style.transform, width: ind.style.width, transition: ind.style.transition };
      ind.style.transition = "none";
      ind.style.width = `${hit.near.w}px`;
      ind.style.transform = `translateX(${hit.cx - hit.near.w / 2}px)`;
    };

    let view: GlassView | null = null;
    const teardown = () => {
      clearPrewarmSub();
      clearDomFollow();
      clearSettle();
      active = wasTraveling = apart = leaving = false;
      press.x = press.v = 0;
      bud.x = 1; bud.v = 0;
      delete host.dataset.glassMoving;
      delete host.dataset.glassTraveling;
      const old = canvas;
      const oldView = view;
      canvas = null;
      view = null;
      engine = null;
      if (oldView) this.segPool.release(oldView);
      clearCanvas(old);
      if (targetBox) place(targetBox);
    };
    const scheduleSettle = () => {
      if (settleTid || !canvas || !view || pressed || apart || leaving || dragX !== null) return;
      if (engine?.lit(view)) {
        settleTid = window.setTimeout(() => {
          settleTid = 0;
          scheduleSettle();
        }, 30);
        return;
      }
      settleTid = window.setTimeout(() => {
        settleTid = 0;
        if (pressed || apart || leaving || dragX !== null) return;
        if (view && engine?.lit(view)) scheduleSettle();
        else teardown();
      }, this.settleMs);
    };

    const createView = (c: HTMLCanvasElement, ctx: CanvasRenderingContext2D): GlassView => {
      const v: GlassView = {
        canvas: c,
        ctx,
        dirty: true, visible: true, button: false, pull: false,
        step: (dt, reduced) => {
          if (view !== v || !active || !targetBox || !engine) return false;
          if (reduced) { teardown(); return false; }
          let goal: LensBox = targetBox;
          const dragging = dragX !== null;
          if (dragging) {
            const hit = clampTrack(dragX ?? mx.x);
            if (hit) goal = { x: hit.cx, y: hit.near.y, w: hit.near.w, h: hit.near.h, r: targetBox.r };
          } else if (apart) {
            goal = { x: mx.x, y: my.x, w: mw.x, h: mh.x, r: targetBox.r };
          }
          const sp = dragging ? SPRINGS.drag : SPRINGS.slide;
          const a = stepSpring(mx, goal.x, sp, dt);
          const b = stepSpring(my, goal.y, sp, dt);
          const cSpring = stepSpring(mw, goal.w, sp, dt);
          const d = stepSpring(mh, goal.h, sp, dt);
          const f = goal.r !== null && stepSpring(mr, goal.r, sp, dt);
          const travelling = !dragging && Math.hypot(mx.x - goal.x, my.x - goal.y) > targetBox.w * 0.06;
          if (wasTraveling && !travelling && !pressed && !apart && !leaving) engine.light(v, { brief: true });
          wasTraveling = travelling;
          const open = pressed || travelling || apart;
          if (!open || leaving) delete host.dataset.glassTraveling;
          else if ("glassMoving" in host.dataset) host.dataset.glassTraveling = "";
          const e = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt);
          const g = stepSpring(bud, leaving ? 0 : 1, SPRINGS.press, dt);
          if (leaving && bud.x < 0.02) { teardown(); return false; }
          const moving = a || b || cSpring || d || e || f || g;
          if (!moving && !pressed && !apart && !leaving && dragX === null) scheduleSettle();
          return moving;
        },
        lens: (): GlassLens | null => {
          if (view !== v || !active || !targetBox || !canvas) return null;
          const s = clamp(bud.x, 0, 1.15);
          if (s < 0.02) return null;
          const p = clamp(press.x, -0.12, 1.15);
          const pc = clamp(press.x);
          const frost = 1 - pc;
          const padX = 16;
          const tall = Math.max(targetBox.h, mh.x);
          const padTop = Math.round(tall * 0.3 + 6);
          const padBottom = Math.round(tall * 1.1 + 8);
          const box = host.getBoundingClientRect();
          const rw = host.offsetWidth || box.width || 142;
          const rh = host.offsetHeight || box.height || 34;
          const unit = Math.max(0.1, (mh.x / LENS_UNITS) * s);
          const swell = 1 + LENS_TRAVEL_H * p;
          const hx = (mw.x / 2) * (1 + LENS_TRAVEL_W * p) * s;
          const hy = (mh.x / 2) * swell * s;
          const bevel = lerp(LENS_UNITS * 0.42, 62 * LENS_OPTICS, pc);
          const pill = targetBox.r === null;
          const radius = pill ? 999 : Math.min(mr.x * swell * s, hx, hy);
          const light = this.opts.getTheme() === "light";
          return {
            left: -padX - (host.clientLeft || 0),
            top: -padTop - (host.clientTop || 0),
            width: rw + 2 * padX,
            height: rh + padTop + padBottom,
            unit, cx: padX + mx.x, cy: padTop + my.x, hx, hy, radius, bodyX: 0,
            bevel: pill ? bevel : Math.min(bevel, (radius / unit) * 1.2),
            band: pill ? undefined : bevel * 0.35,
            shadow: (light ? 0.12 : 0.42) * lerp(0.55, 1, pc),
            shadowSoftness: 34 * LENS_OPTICS * lerp(0.6, 1, pc),
            shadowOffset: 22 * LENS_OPTICS * lerp(0.5, 1, pc),
            strength: pc, color: colorRgb, surface, edgeClear: 0,
            border: light ? [0, 0, 0] : [1, 1, 1],
            borderAlpha: light ? 0.08 : 0.46,
            borderWidth: light ? 0.5 : 0.85,
            tune: light ? undefined : DARK_LENS_TUNE,
            refraction: {
              paint: (back, front) => {
                back.translate(padX, padTop);
                front.translate(padX, padTop);
                paintTextOptions(back, front, host, selectedColor, through);
              },
              refract: lerp(6, 37, pc) * LENS_OPTICS * lerp(0.06, 1, pc) * (light ? 1 : 1.12),
              magnify: (light ? 0.12 : 0.14) * pc, dispersion: (light ? 0.12 : 0.16) * pc,
              blurCenter: lerp(0.35, 4, frost), blurEdge: lerp(2.2, 4, frost), frost
            },
            cursorLight: true, pointerLight: true,
            reflection: {
              height: tall,
              paint: (around, reach) => {
                drawAround(around, this.opts.getScopeRoot(), { left: box.left - padX, top: box.top - padTop, width: rw + 2 * padX, height: rh + padTop + padBottom }, reach, {
                  skip: (el) => el === canvas || el.hasAttribute("data-glass-skip"),
                  onStale: () => { if (view === v) { v.dirty = true; engine?.wake(); } }
                });
              }
            },
            screenX: box.left + mx.x, screenY: box.top + my.x
          };
        },
        drawn: () => {
          if (view !== v || !active || "glassMoving" in host.dataset) return;
          host.dataset.glassMoving = "";
          host.dataset.glassTraveling = "";
        },
        lost: () => deactivateImmediate()
      };
      return v;
    };

    const ensureActive = (): GlassEngine | null => {
      clearSettle();
      if (canvas && engine && view) return engine;
      if (isReducedMotionPreferred() || !this.opts.canActivateWebGL2()) return null;
      const c = createGlassCanvas(host, "lens");
      c.style.zIndex = "30";
      const ctx = c.getContext("2d");
      if (!ctx) { clearCanvas(c); return null; }
      const v = createView(c, ctx);
      canvas = c;
      view = v;
      engine = this.segPool.acquire(v);
      if (!engine) { canvas = null; view = null; clearCanvas(c); return null; }
      return engine;
    };

    const syncSelection = (slide: boolean) => {
      const keepColor = selectedColor;
      const old = targetBox;
      const next = measure();
      if (next && old && Math.abs(next.x - old.x) < 0.5 && Math.abs(next.y - old.y) < 0.5 && Math.abs(next.w - old.w) < 0.5 && Math.abs(next.h - old.h) < 0.5 && next.r === old.r) return;
      if (apart) { apart = leaving = false; clearTimeout(graceTid); graceTid = 0; }
      if (!slide || !next || !old || isReducedMotionPreferred() || !this.opts.canActivateWebGL2()) {
        targetBox = next;
        if (active && !pressed) teardown();
        return;
      }
      if (!active && isPipelineInFlight("engine")) {
        targetBox = next;
        return;
      }
      selectedColor = keepColor;
      clearSettle();
      const eng = ensureActive();
      if (!eng) { targetBox = next; return; }
      if (!active) { place(old); active = true; }
      targetBox = next;
      if (view) view.dirty = true;
      eng.wake();
    };

    targetBox = measure();
    if (targetBox) place(targetBox);

    const ac = new AbortController();
    const localX = (e: PointerEvent) => e.clientX - host.getBoundingClientRect().left;
    const appear = () => {
      holdTid = 0;
      if (!pressed || active || !targetBox || isPipelineInFlight("engine")) return;
      const x = dragX ?? downX;
      const hit = clampTrack(x);
      if (!hit) return;
      const eng = ensureActive();
      if (!eng) return;
      place({ x: hit.cx, y: hit.near.y, w: hit.near.w, h: hit.near.h, r: targetBox.r });
      bud.x = bud.v = 0; press.x = 1; press.v = 0; apart = active = true; dragX = x;
      if (view) view.dirty = true;
      eng.wake();
    };
    const upgradeToWebGL = () => {
      unsubPrewarm = null;
      if (!domFollow || active || !pressed || isReducedMotionPreferred() || !this.opts.canActivateWebGL2()) return;
      clearDomFollow();
      const eng = ensureActive();
      if (!eng) return;
      const hit = clampTrack(dragX ?? downX);
      if (hit && targetBox) place({ x: hit.cx, y: hit.near.y, w: hit.near.w, h: hit.near.h, r: targetBox.r });
      else if (targetBox) place(targetBox);
      press.x = 1; press.v = 0; bud.x = 1; bud.v = 0; active = true;
      if (view) view.dirty = true;
      eng.wake();
    };
    const leave = () => { graceTid = 0; if (apart && !pressed) { leaving = true; engine?.wake(); } };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      if (e.pointerType === "mouse" && e.buttons === 0) { onUp(e); return; }
      const x = localX(e);
      if (!moved && Math.abs(x - downX) < 4) return;
      moved = true; dragX = x;
      if (domFollow && !active) { applyDomFollow(x); return; }
      if (holdTid) { clearTimeout(holdTid); holdTid = 0; appear(); }
      engine?.wake();
    };
    const detach = () => togglePtr(false, onMove, onUp);
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = -1; detach(); clearTimeout(holdTid); holdTid = 0; pressed = false;
      const wasDom = domFollow;
      if (wasDom) { clearPrewarmSub(); clearDomFollow(); }
      if (moved && dragX !== null && e.type === "pointerup") {
        const near = nearest(dragX);
        if (near && near.el !== activeItem()) {
          near.el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
          near.el.click();
        } else apart = false;
      }
      if (wasDom) { dragX = null; return; }
      if (apart) {
        if (e.type === "pointercancel") leave();
        else graceTid = window.setTimeout(leave, LENS_GRACE_MS);
      }
      dragX = null; engine?.wake();
    };
    const deactivateImmediate = () => {
      clearPrewarmSub();
      clearDomFollow();
      clearTimeout(holdTid); clearTimeout(graceTid);
      holdTid = graceTid = 0;
      pressed = false; finger = -1; dragX = null;
      detach(); teardown();
    };

    host.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || finger !== -1 || isReducedMotionPreferred()) return;
      kickPrewarmNow();
      if (!this.opts.canActivateWebGL2()) return;
      const opt = e.target instanceof Element ? e.target.closest('[role="radio"]') : null;
      if (!opt || isDisabledEl(opt)) return;
      const latest = measure();
      if (!latest) return;
      targetBox = latest;
      clearTimeout(holdTid); clearTimeout(graceTid); clearSettle();
      if (leaving) { leaving = apart = false; bud.x = 1; bud.v = 0; }
      pressed = true; finger = e.pointerId; moved = false; downX = localX(e);
      if (!active && isPipelineInFlight("engine")) {
        domFollow = true;
        clearPrewarmSub();
        unsubPrewarm = onPipelineReady("engine", upgradeToWebGL);
      } else if (!active && opt !== activeItem()) {
        holdTid = window.setTimeout(appear, LENS_HOLD_MS);
      } else {
        const eng = ensureActive();
        if (eng) {
          if (!active) { place(latest); active = true; }
          if (view) view.dirty = true;
          eng.wake();
        }
      }
      togglePtr(true, onMove, onUp);
    }, { signal: ac.signal });
    addEventListener("blur", () => { if (finger !== -1 || domFollow || pressed) deactivateImmediate(); }, { signal: ac.signal });
    const onSelect = () => queueMicrotask(() => syncSelection(true));
    host.addEventListener("click", onSelect, { passive: true, signal: ac.signal });
    host.addEventListener("change", onSelect, { passive: true, signal: ac.signal });
    host.addEventListener("dragstart", (e) => { if (finger !== -1) e.preventDefault(); }, { signal: ac.signal });

    let attrMo: MutationObserver | null = null;
    if (typeof MutationObserver === "function") {
      attrMo = new MutationObserver(() => { if (!pressed) syncSelection(true); });
      for (const opt of optionEls()) attrMo.observe(opt, { attributes: true, attributeFilter: ["aria-checked"] });
    }

    return {
      kind: "segmented",
      hasActiveCanvas: () => canvas !== null,
      refreshTheme: () => {
        measureColors(true);
        if (!targetBox) targetBox = measure(true);
        if (canvas && engine && view) { view.dirty = true; engine.invalidateColors(); engine.wake(); }
      },
      deactivateImmediate,
      dispose: () => { ac.abort(); attrMo?.disconnect(); deactivateImmediate(); }
    };
  }
}
