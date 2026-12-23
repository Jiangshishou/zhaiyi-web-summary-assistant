export interface SpringAnimationControls { stop(): void; readonly finished: Promise<void>; }
export interface DragBounds { min: number; max: number; }
interface SpringTransformOptions { duration: number; velocity?: number; distance?: number; }
interface TransformState { x: number; y: number; scale: number; }

const activeAnimations = new WeakMap<HTMLElement, SpringAnimationControls>();
export const PANEL_DRAG_MARGIN = 8;
const SPRING_SAMPLE_STEPS = 24;
const SPRING_SETTLE_FACTOR = 1.45;

function springProgress(t: number, duration: number, v0 = 0): number {
  if (t <= 0) return 0;
  const omega = (2 * Math.PI) / Math.max(duration, 0.05);
  return 1 - Math.exp(-omega * t) * (1 + (omega - Math.min(Math.max(v0, 0), omega * 2)) * t);
}

function formatTransform({ x, y, scale }: TransformState): string {
  const rx = Math.abs(x) < 0.001 ? 0 : Number(x.toFixed(3));
  const ry = Math.abs(y) < 0.001 ? 0 : Number(y.toFixed(3));
  const rs = Math.abs(scale - 1) < 0.0001 ? 1 : Number(scale.toFixed(4));
  return rs === 1 ? `translate3d(${rx}px, ${ry}px, 0)` : `translate3d(${rx}px, ${ry}px, 0) scale(${rs})`;
}

function lerpTransform(a: TransformState, b: TransformState, p: number): string {
  return formatTransform({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, scale: a.scale + (b.scale - a.scale) * p });
}

export function animateSpringTransform(element: HTMLElement, from: TransformState, to: TransformState, options: SpringTransformOptions): SpringAnimationControls {
  stopPanelAnimation(element);
  const totalSeconds = Math.max(options.duration, 0.05) * SPRING_SETTLE_FACTOR;
  const v0 = options.velocity && options.distance && options.distance > 1 ? Math.abs(options.velocity) / options.distance : 0;
  const finalTransform = formatTransform(to);
  let controls: SpringAnimationControls;

  if (typeof element.animate === "function") {
    const keyframes: Keyframe[] = Array.from({ length: SPRING_SAMPLE_STEPS + 1 }, (_, i) => {
      const offset = i / SPRING_SAMPLE_STEPS;
      const p = i === 0 ? 0 : i === SPRING_SAMPLE_STEPS ? 1 : springProgress(offset * totalSeconds, options.duration, v0);
      return { offset, transform: lerpTransform(from, to, p) };
    });
    const animation = element.animate(keyframes, { duration: Math.round(totalSeconds * 1000), easing: "linear", fill: "forwards" });
    let stopped = false;
    const finished = animation.finished.then(() => {
      if (stopped) return;
      element.style.transform = finalTransform;
      try { animation.cancel(); } catch { /* idle */ }
    });
    finished.catch(() => {});
    controls = {
      finished,
      stop() {
        if (stopped) return;
        stopped = true;
        try {
          if (typeof animation.commitStyles === "function") animation.commitStyles();
          else { const t = getComputedStyle(element).transform; if (t && t !== "none") element.style.transform = t; }
        } catch { /* hidden */ }
        try { animation.cancel(); } catch { /* canceled */ }
      }
    };
  } else {
    let frameId: number | undefined, settled = false;
    let resolveFinished!: () => void, rejectFinished!: (reason?: unknown) => void;
    const finished = new Promise<void>((res, rej) => { resolveFinished = res; rejectFinished = rej; });
    finished.catch(() => {});
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    const tick = (now: number): void => {
      if (settled) return;
      const elapsed = Math.max(0, (now - startedAt) / 1000);
      if (elapsed >= totalSeconds) { settled = true; frameId = undefined; element.style.transform = finalTransform; resolveFinished(); return; }
      element.style.transform = lerpTransform(from, to, springProgress(elapsed, options.duration, v0));
      frameId = requestAnimationFrame(tick);
    };
    if (typeof requestAnimationFrame === "function") frameId = requestAnimationFrame(tick);
    else { settled = true; element.style.transform = finalTransform; resolveFinished(); }
    controls = {
      finished,
      stop() {
        if (settled) return;
        settled = true;
        if (frameId !== undefined && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frameId);
        frameId = undefined;
        rejectFinished(new Error("Spring animation aborted"));
      }
    };
  }

  activeAnimations.set(element, controls);
  return controls;
}

export function readCurrentTransformOffset(element: HTMLElement): { x: number; y: number } {
  const transform = getComputedStyle(element).transform || element.style.transform;
  if (!transform || transform === "none") return { x: 0, y: 0 };
  if (typeof DOMMatrix === "function") {
    try { const m = new DOMMatrix(transform); return { x: Number.isFinite(m.m41) ? m.m41 : 0, y: Number.isFinite(m.m42) ? m.m42 : 0 }; } catch { /* regex */ }
  }
  const t3d = /translate3d\(\s*([-\d.e+]+)px,\s*([-\d.e+]+)px/i.exec(transform);
  if (t3d) return { x: Number(t3d[1]) || 0, y: Number(t3d[2]) || 0 };
  const mat = /matrix\(([^)]+)\)/i.exec(transform);
  if (mat) {
    const p = mat[1].split(",").map((s) => Number(s.trim()));
    if (p.length >= 6 && Number.isFinite(p[4]) && Number.isFinite(p[5])) return { x: p[4], y: p[5] };
  }
  return { x: 0, y: 0 };
}

export function resolveDragBounds(viewportSize: number, panelSize: number, margin = PANEL_DRAG_MARGIN): DragBounds {
  const far = viewportSize - panelSize - margin;
  return far < margin ? { min: far, max: margin } : { min: margin, max: far };
}

export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (!Number.isFinite(dimension) || dimension <= 0 || Number.isNaN(overshoot) || overshoot === 0) return 0;
  if (!Number.isFinite(overshoot)) return overshoot > 0 ? dimension : -dimension;
  const c = Number.isFinite(constant) && constant > 0 ? constant : 0.55;
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

export function rubberbandClamp(value: number, min: number, max: number, dimension: number): number {
  const lower = min <= max ? min : max, upper = min <= max ? max : min;
  if (!Number.isFinite(dimension) || dimension <= 0) return Math.min(Math.max(value, lower), upper);
  if (value < lower) return lower + rubberband(value - lower, dimension);
  if (value > upper) return upper + rubberband(value - upper, dimension);
  return value;
}

export function calculateVelocity(history: Array<{ x: number; y: number; time: number }>): { vx: number; vy: number } {
  if (history.length < 2) return { vx: 0, vy: 0 };
  const first = history[0], last = history[history.length - 1], dt = last.time - first.time;
  return dt === 0 ? { vx: 0, vy: 0 } : { vx: ((last.x - first.x) / dt) * 1000, vy: ((last.y - first.y) / dt) * 1000 };
}

export function animatePanelMomentum(
  panel: HTMLElement, currentLeft: number, currentTop: number, velocityX: number, velocityY: number,
  panelWidth: number, panelHeight: number, onComplete: () => void, reducedMotion = false
): void {
  stopPanelAnimation(panel);
  const decel = 0.998 / (1 - 0.998) / 1000;
  const h = resolveDragBounds(window.innerWidth, panelWidth), v = resolveDragBounds(window.innerHeight, panelHeight);
  const tl = Math.min(Math.max(currentLeft + velocityX * decel, h.min), h.max);
  const tt = Math.min(Math.max(currentTop + velocityY * decel, v.min), v.max);
  const dx = tl - currentLeft, dy = tt - currentTop;
  const commit = (l: number, t: number): void => {
    panel.style.left = `${l}px`; panel.style.top = `${t}px`; panel.style.transform = "";
    activeAnimations.delete(panel); onComplete();
  };
  if (reducedMotion || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) { commit(tl, tt); return; }
  animateSpringTransform(panel, { x: 0, y: 0, scale: 1 }, { x: dx, y: dy, scale: 1 }, {
    duration: 0.4, velocity: Math.hypot(velocityX, velocityY), distance: Math.hypot(dx, dy)
  }).finished.then(
    () => commit(tl, tt),
    () => { const off = readCurrentTransformOffset(panel); commit(currentLeft + off.x, currentTop + off.y); }
  );
}

function registerTransitionAnimation(panel: HTMLElement, onEnd: () => void): void {
  let done = false;
  const handler = (): void => {
    if (done) return;
    done = true; panel.removeEventListener("transitionend", handler); activeAnimations.delete(panel); onEnd();
  };
  panel.addEventListener("transitionend", handler, { once: true });
  activeAnimations.set(panel, { finished: Promise.resolve(), stop() { if (!done) { done = true; panel.removeEventListener("transitionend", handler); } } });
}

export function animatePanelOpen(panel: HTMLElement, reducedMotion = false): void {
  stopPanelAnimation(panel);
  panel.style.opacity = "0";
  if (reducedMotion) {
    panel.style.transform = "none"; panel.style.transition = "opacity 0.2s ease-out"; panel.getBoundingClientRect(); panel.style.opacity = "1";
    registerTransitionAnimation(panel, () => { panel.style.transition = ""; });
    return;
  }
  panel.style.transform = "translate3d(0px, -4px, 0) scale(0.98)";
  const controls = animateSpringTransform(panel, { x: 0, y: -4, scale: 0.98 }, { x: 0, y: 0, scale: 1 }, { duration: 0.4 });
  panel.style.transition = "opacity 0.2s ease-out"; panel.getBoundingClientRect(); panel.style.opacity = "1";
  const timer = setTimeout(() => { panel.style.transition = ""; }, 200);
  const origStop = controls.stop;
  activeAnimations.set(panel, { finished: controls.finished, stop() { clearTimeout(timer); origStop(); } });
}

export function animatePanelClose(panel: HTMLElement, onComplete: () => void, reducedMotion = false): void {
  stopPanelAnimation(panel);
  panel.style.transition = "opacity 120ms cubic-bezier(0.4, 0, 1, 1)";
  if (reducedMotion) {
    panel.style.opacity = "0";
    registerTransitionAnimation(panel, () => { panel.style.transition = ""; onComplete(); });
    return;
  }
  const controls = animateSpringTransform(panel, { x: 0, y: 0, scale: 1 }, { x: 0, y: -4, scale: 0.98 }, { duration: 0.3 });
  panel.style.opacity = "0";
  controls.finished.then(() => { panel.style.transition = ""; activeAnimations.delete(panel); onComplete(); }).catch(() => {});
}

export function stopPanelAnimation(element: HTMLElement): void {
  const controls = activeAnimations.get(element);
  if (!controls) return;
  activeAnimations.delete(element);
  controls.stop();
}
