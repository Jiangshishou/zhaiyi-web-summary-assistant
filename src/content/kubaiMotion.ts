import { prefersReducedMotion } from "./panelDom";

export type KubaiFxTarget = "all" | readonly (string | readonly string[])[];
type NumOrSeries = number | readonly number[];
type Point2D = readonly [number, number];

interface KubaiFxCommon {
  readonly on?: KubaiFxTarget;
  readonly o?: Point2D;
  readonly fill?: Readonly<Record<string, unknown>>;
}

export type KubaiLineFx =
  | (KubaiFxCommon & { readonly t: "shake"; readonly x?: number; readonly ms?: number })
  | (KubaiFxCommon & { readonly t: "draw"; readonly stagger?: number })
  | (KubaiFxCommon & {
      readonly t: "keys";
      readonly x?: NumOrSeries;
      readonly y?: NumOrSeries;
      readonly r?: NumOrSeries;
      readonly s?: NumOrSeries;
      readonly sx?: NumOrSeries;
      readonly sy?: NumOrSeries;
      readonly gx?: NumOrSeries;
      readonly gy?: NumOrSeries;
      readonly a?: NumOrSeries;
      readonly ghost?: boolean;
      readonly ms?: number;
      readonly by?: boolean;
      readonly stagger?: number;
    })
  | (KubaiFxCommon & {
      readonly t: "bounce";
      readonly by?: boolean;
      readonly stagger?: number;
      readonly amp?: number;
      readonly dir?: "up" | "down";
    })
  | (KubaiFxCommon & { readonly t: "rotate"; readonly deg?: number; readonly dip?: number })
  | (KubaiFxCommon & { readonly t: "orbit"; readonly R?: number; readonly turns?: number })
  | (KubaiFxCommon & {
      readonly t: "turn";
      readonly at: readonly number[];
      readonly step: number;
      readonly ms?: number;
      readonly edge?: readonly [number, number];
    });

export interface KubaiMotionHandle {
  play(): void;
  hover(on: boolean): void;
  rest(): void;
  destroy(): void;
  readonly loops: boolean;
}

interface Pose {
  x?: number;
  y?: number;
  r?: number;
  s?: number;
  sx?: number;
  sy?: number;
  gx?: number;
  gy?: number;
  a?: number;
  w?: number;
  o?: Point2D;
}

const TAU = Math.PI * 2;
const KEY_STEP_MS = 150;
const KEY_SETTLE_S = 0.42;
const KEY_CHANNELS = ["x", "y", "r", "s", "sx", "sy", "gx", "gy", "a"] as const;
const IDENTITY: Record<(typeof KEY_CHANNELS)[number], number> = {
  x: 0,
  y: 0,
  r: 0,
  s: 1,
  sx: 1,
  sy: 1,
  gx: 1,
  gy: 1,
  a: 1
};
const PATH_ARITY: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const BLOCKED_TRIGGER_SEL =
  ':disabled, [disabled], [aria-disabled="true"], .loading, .spinning, .is-busy, .source-refresh-loading, .success, .failure, [data-action="fetch-provider-models"]';
const TRIGGER_SEL = "button, summary, [role='switch'], [role='button']";

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const round3 = (n: number): number => +n.toFixed(3);
const easeOut3 = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut3 = (t: number): number => {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};

function impulse(t: number, hz = 1.8, z = 0.42): number {
  if (t <= 0) return 0;
  const w = TAU * hz;
  const wd = w * Math.sqrt(1 - z * z);
  const tp = Math.atan(wd / (z * w)) / wd;
  const peak = Math.exp(-z * w * tp) * Math.sin(wd * tp);
  return (Math.exp(-z * w * t) * Math.sin(wd * t)) / peak;
}

function settle(t: number, hz = 2.2, z = 0.55): number {
  if (t <= 0) return 1;
  const w = TAU * hz;
  const wd = w * Math.sqrt(1 - z * z);
  return Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
}

function scalePath(d: string, sx = 1, sy = 1, ox = 12, oy = 12): string {
  const tokens = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const tx = (v: number, rel: boolean): number => round3(rel ? v * sx : ox + (v - ox) * sx);
  const ty = (v: number, rel: boolean): number => round3(rel ? v * sy : oy + (v - oy) * sy);
  let out = "";
  let cmd = "";
  for (let i = 0; i < tokens.length; ) {
    if (/[a-z]/i.test(tokens[i])) {
      cmd = tokens[i++];
      out += cmd;
      if (!PATH_ARITY[cmd.toLowerCase()]) continue;
    }
    const lower = cmd.toLowerCase();
    const rel = cmd !== cmd.toUpperCase();
    const n = PATH_ARITY[lower];
    if (!n) break;
    const nums = tokens.slice(i, i + n).map(Number);
    i += n;
    const mapped =
      lower === "h"
        ? [tx(nums[0], rel)]
        : lower === "v"
          ? [ty(nums[0], rel)]
          : lower === "a"
            ? [round3(Math.abs(nums[0] * sx)), round3(Math.abs(nums[1] * sy)), nums[2], nums[3], sx * sy < 0 ? 1 - nums[4] : nums[4], tx(nums[5], rel), ty(nums[6], rel)]
            : nums.map((v, p) => (p % 2 ? ty(v, rel) : tx(v, rel)));
    out += (/[a-z]$/i.test(out) ? "" : " ") + mapped.join(" ");
  }
  return out;
}

function layerPaths(el: Element): SVGPathElement[] {
  return el.tagName.toLowerCase() === "path" ? [el as SVGPathElement] : [...el.querySelectorAll<SVGPathElement>("path")];
}

function effectDuration(spec: KubaiLineFx, groupCount: number): number {
  switch (spec.t) {
    case "shake":
      return spec.ms ?? 520;
    case "draw":
      return 380 + (groupCount - 1) * (spec.stagger ?? 150) + 40;
    case "bounce":
      return 720 + (spec.by ? (groupCount - 1) * (spec.stagger ?? 90) : 0);
    case "rotate":
      return Math.abs(spec.deg ?? 360) >= 180 ? 1050 : 820;
    case "orbit":
      return 700 * (spec.turns ?? 1);
    case "turn":
      return spec.ms ?? 1100;
    case "keys": {
      if (spec.ms) return spec.ms + KEY_SETTLE_S * 1000;
      let maxFrames = 1;
      for (const k of KEY_CHANNELS) {
        const val = spec[k];
        if (Array.isArray(val) && val.length > maxFrames) maxFrames = val.length;
      }
      return 190 + (maxFrames - 1) * KEY_STEP_MS + KEY_SETTLE_S * 1000 + (spec.by ? 70 : 0);
    }
  }
}

function evalEffectPose(spec: KubaiLineFx, elapsed: number, groupIdx: number): Pose {
  switch (spec.t) {
    case "shake": {
      const ms = spec.ms ?? 520;
      const u = elapsed / ms;
      return { x: (spec.x ?? 0.7) * Math.sin(TAU * 7 * u) * Math.sin(Math.PI * clamp01(u)) };
    }
    case "draw":
      return { w: easeOut3((elapsed - groupIdx * (spec.stagger ?? 150)) / 380) };
    case "bounce": {
      const s = (elapsed - (spec.by ? groupIdx * (spec.stagger ?? 90) : 0)) / 1000;
      const amp = spec.amp ?? 1.6;
      const a = impulse(s - 0.07, 1.9, 0.45);
      const i = s > 0 && s < 0.07 ? Math.sin((Math.PI * s) / 0.07) : 0;
      const c = impulse(s - 0.07, 3.8, 0.5);
      return {
        y: spec.dir === "down" ? amp * a : -amp * Math.max(a, -0.35),
        sy: 1 - 0.07 * i + 0.03 * Math.max(c, -0.6),
        sx: 1 + 0.04 * i
      };
    }
    case "rotate": {
      const s = elapsed / 1000;
      const deg = spec.deg ?? 360;
      const wide = Math.abs(deg) >= 180;
      const total = wide ? 1050 : 820;
      const out: Pose = { r: deg * (1 - settle(s, wide ? 1.25 : 1.9, wide ? 0.62 : 0.5)) };
      if (spec.dip) out.s = 1 - spec.dip * clamp01(elapsed / 50) * clamp01((total - elapsed) / 260);
      return out;
    }
    case "orbit": {
      const turns = spec.turns ?? 1;
      const s = TAU * turns * easeInOut3(elapsed / (700 * turns));
      const radius = spec.R ?? 0.9;
      return { x: radius * Math.sin(s), y: radius * (Math.cos(s) - 1) * 0.9 };
    }
    case "turn": {
      const ms = spec.ms ?? 1100;
      const rad = Math.PI / 180;
      const baseAngle = spec.at[groupIdx] ?? 0;
      const angle = baseAngle + spec.step * ((elapsed % ms) / ms);
      const [edgeStart, edgeEnd] = spec.edge ?? [70, 90];
      const dist = Math.abs(((angle + 540) % 360) - 180);
      const denom = Math.sin(baseAngle * rad);
      return {
        gx: denom === 0 ? 1 : Math.sin(angle * rad) / denom,
        a: 1 - clamp01((dist - edgeStart) / (edgeEnd - edgeStart))
      };
    }
    case "keys": {
      const activeChannels = KEY_CHANNELS.filter((k) => spec[k] != null);
      let maxFrames = 1;
      for (const k of activeChannels) {
        const val = spec[k];
        if (Array.isArray(val) && val.length > maxFrames) maxFrames = val.length;
      }
      const localElapsed = spec.by ? elapsed - groupIdx * (spec.stagger ?? 70) : elapsed;
      const holdMs = spec.ms ?? 190 + (maxFrames - 1) * KEY_STEP_MS;
      const out: Pose = {};
      for (const k of activeChannels) {
        const raw = spec[k]!;
        const frames = Array.isArray(raw) ? (raw as readonly number[]) : [raw as number];
        const base = IDENTITY[k];
        const restVal = k === "a" && spec.ghost ? 0 : base;
        const stops = [restVal, ...frames];
        const last = frames[frames.length - 1];
        if (localElapsed <= 0) {
          out[k] = restVal;
        } else if (localElapsed < holdMs) {
          const stepMs = holdMs / frames.length;
          const segDir = (idx: number): number => Math.sign(stops[idx + 1] - stops[idx]);
          let startIdx = Math.min(frames.length - 1, Math.floor(localElapsed / stepMs));
          let endIdx = startIdx + 1;
          const d = segDir(startIdx);
          if (d) {
            while (startIdx > 0 && segDir(startIdx - 1) === d) startIdx -= 1;
            while (endIdx < frames.length && segDir(endIdx) === d) endIdx += 1;
          }
          const span = (localElapsed - startIdx * stepMs) / ((endIdx - startIdx) * stepMs);
          out[k] = stops[startIdx] + (stops[endIdx] - stops[startIdx]) * (startIdx === 0 ? easeOut3(span) : easeInOut3(span));
        } else {
          out[k] =
            k === "a"
              ? last + (restVal - last) * easeOut3((localElapsed - holdMs) / (KEY_SETTLE_S * 600))
              : base + (last - base) * settle((localElapsed - holdMs) / 1000);
        }
      }
      return out;
    }
  }
}

function resolveTargets(spec: KubaiLineFx): string[][] {
  if (!spec.on || spec.on === "all") return [["all"]];
  const raw = spec.on.map((item) => (Array.isArray(item) ? [...item] : [item as string]));
  return ("by" in spec && spec.by) || spec.t === "draw" || spec.t === "turn" ? raw : [raw.flat()];
}

function combinePose(a: Pose, b: Pose): Pose {
  return {
    x: (a.x ?? 0) + (b.x ?? 0),
    y: (a.y ?? 0) + (b.y ?? 0),
    r: (a.r ?? 0) + (b.r ?? 0),
    s: (a.s ?? 1) * (b.s ?? 1),
    sx: (a.sx ?? 1) * (b.sx ?? 1),
    sy: (a.sy ?? 1) * (b.sy ?? 1),
    gx: a.gx === undefined ? b.gx : b.gx === undefined ? a.gx : a.gx * b.gx,
    gy: a.gy === undefined ? b.gy : b.gy === undefined ? a.gy : a.gy * b.gy,
    a: a.a === undefined ? b.a : b.a === undefined ? a.a : a.a * b.a,
    w: a.w === undefined ? b.w : b.w === undefined ? a.w : Math.min(a.w, b.w),
    o: b.o ?? a.o
  };
}

function formatTransform(pose: Pose): string {
  const [ox, oy] = pose.o ?? [12, 12];
  const s = pose.s ?? 1;
  return `translate(${round3((pose.x ?? 0) + ox)} ${round3((pose.y ?? 0) + oy)}) rotate(${round3(pose.r ?? 0)}) scale(${round3(s * (pose.sx ?? 1))} ${round3(s * (pose.sy ?? 1))}) translate(${-ox} ${-oy})`;
}

export function attachKubaiMotion(svg: SVGSVGElement, fx: KubaiLineFx | readonly KubaiLineFx[]): KubaiMotionHandle {
  const specs = (Array.isArray(fx) ? fx : [fx]) as readonly KubaiLineFx[];
  const entries = specs.map((spec) => {
    const groups = resolveTargets(spec);
    return { spec, groups, len: effectDuration(spec, groups.length), loop: spec.t === "turn", o: spec.o };
  });

  const layerNames = [...new Set(entries.flatMap((entry) => entry.groups.flat()))];
  const layers = Object.fromEntries(
    layerNames.map((name) => [name, [...svg.querySelectorAll<SVGElement>(`[data-l="${name}"]`)]])
  );
  const isGhost = Object.fromEntries(
    layerNames.map((name) => [name, (layers[name] ?? []).some((el) => el.getAttribute("opacity") === "0")])
  );
  const isLoop = entries.some((entry) => entry.loop);
  const origD = new Map<SVGPathElement, string>();

  for (const entry of entries) {
    if (entry.spec.t !== "draw") continue;
    for (const group of entry.groups.flat()) {
      for (const el of layers[group] ?? []) {
        for (const p of layerPaths(el)) {
          if (!p.hasAttribute("pathLength")) p.setAttribute("pathLength", "1");
        }
      }
    }
  }

  const totalMs = Math.max(0, ...entries.map((entry) => entry.len));
  const reqFrame = (cb: FrameRequestCallback): number | ReturnType<typeof setTimeout> =>
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(cb)
      : setTimeout(() => cb(Date.now()), 16);
  const cancelFrame = (id: number | ReturnType<typeof setTimeout>): void => {
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id as number);
    else clearTimeout(id);
  };

  let rafId: number | ReturnType<typeof setTimeout> = 0;
  let startTime = 0;
  let running = false;
  let hovered = false;
  let stopAt = Infinity;

  const rest = (): void => {
    cancelFrame(rafId);
    rafId = 0;
    running = false;
    hovered = false;
    stopAt = Infinity;
    for (const name of layerNames) {
      for (const el of layers[name] ?? []) {
        el.removeAttribute("transform");
        if (isGhost[name]) el.setAttribute("opacity", "0");
        else el.removeAttribute("opacity");
        el.removeAttribute("stroke-dasharray");
        el.removeAttribute("stroke-opacity");
      }
    }
    for (const [pathEl, d] of origD) {
      if (pathEl.getAttribute("d") !== d) pathEl.setAttribute("d", d);
    }
  };

  const applyFrame = (elapsed: number): void => {
    const merged: Record<string, Pose> = {};
    for (const entry of entries) {
      entry.groups.forEach((groupLayers, idx) => {
        const pose = evalEffectPose(entry.spec, elapsed, idx);
        for (const name of groupLayers) {
          merged[name] = combinePose(merged[name] ?? {}, { ...pose, o: entry.o });
        }
      });
    }

    const scaledPaths = new Map<SVGPathElement, { depth: number; gx: number; gy: number; o: Point2D }>();
    for (const name of layerNames) {
      const pose = merged[name];
      if (!pose) continue;
      for (const el of layers[name] ?? []) {
        el.setAttribute("transform", formatTransform(pose));
        if (pose.a !== undefined || isGhost[name]) {
          el.setAttribute("opacity", String(round3(clamp01(pose.a ?? 0))));
        } else {
          el.removeAttribute("opacity");
        }
        if (pose.w !== undefined) {
          el.setAttribute("stroke-dasharray", `${round3(clamp01(pose.w))} 2`);
          el.setAttribute("stroke-opacity", pose.w < 0.01 ? "0" : "1");
        } else {
          el.removeAttribute("stroke-dasharray");
          el.removeAttribute("stroke-opacity");
        }
        const gx = pose.gx ?? 1;
        const gy = pose.gy ?? 1;
        if (Math.abs(gx - 1) > 1e-6 || Math.abs(gy - 1) > 1e-6) {
          for (const pathEl of layerPaths(el)) {
            let depth = 0;
            for (let cur: Node | null = pathEl; cur && cur !== el; cur = cur.parentNode) depth += 1;
            const prev = scaledPaths.get(pathEl);
            if (!prev || depth < prev.depth) {
              scaledPaths.set(pathEl, { depth, gx, gy, o: pose.o ?? [12, 12] });
            }
          }
        }
      }
    }

    for (const [pathEl, cfg] of scaledPaths) {
      if (!origD.has(pathEl)) origD.set(pathEl, pathEl.getAttribute("d") ?? "");
      const nextD = scalePath(origD.get(pathEl) ?? "", cfg.gx, cfg.gy, cfg.o[0], cfg.o[1]);
      if (pathEl.getAttribute("d") !== nextD) pathEl.setAttribute("d", nextD);
    }
    for (const [pathEl, d] of origD) {
      if (!scaledPaths.has(pathEl) && pathEl.getAttribute("d") !== d) {
        pathEl.setAttribute("d", d);
      }
    }
  };

  const tick = (now: number): void => {
    if (!running || !svg.isConnected) {
      rest();
      return;
    }
    const elapsed = (typeof now === "number" ? now : Date.now()) - startTime;
    const done = isLoop
      ? totalMs <= 0 || (!hovered && elapsed >= (Number.isFinite(stopAt) ? stopAt : Math.ceil(Math.max(elapsed, 1) / totalMs) * totalMs - 16))
      : elapsed >= totalMs;
    if (done) {
      rest();
      return;
    }
    applyFrame(elapsed);
    rafId = reqFrame(tick);
  };

  const play = (): void => {
    if (!entries.length || !svg.isConnected || prefersReducedMotion() || (running && isLoop)) return;
    cancelFrame(rafId);
    running = true;
    startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    stopAt = hovered ? Infinity : totalMs - 16;
    rafId = reqFrame(tick);
  };

  const hover = (on: boolean): void => {
    hovered = Boolean(on);
    if (hovered) {
      stopAt = Infinity;
      play();
    } else if (running && isLoop && totalMs > 0) {
      const elapsed = Math.max(1, (typeof performance !== "undefined" ? performance.now() : Date.now()) - startTime);
      stopAt = Math.ceil(elapsed / totalMs) * totalMs - 16;
    }
  };

  return { play, hover, rest, destroy: rest, loops: isLoop };
}

export function bindKubaiHoverMotion(
  root: ShadowRoot | HTMLElement,
  getFx: (name: string) => KubaiLineFx | readonly KubaiLineFx[] | undefined
): { stopAll(): void; destroy(): void } {
  const handles = new WeakMap<SVGSVGElement, KubaiMotionHandle>();
  const activeHandles = new Set<KubaiMotionHandle>();
  let activeTrigger: HTMLElement | null = null;
  let activeFocusTrigger: HTMLElement | null = null;

  const stopAll = (): void => {
    for (const handle of activeHandles) handle.rest();
    activeHandles.clear();
    activeTrigger = null;
    activeFocusTrigger = null;
  };

  const triggerPlay = (trigger: HTMLElement): void => {
    if (prefersReducedMotion() || trigger.matches(BLOCKED_TRIGGER_SEL)) return;
    for (const svg of trigger.querySelectorAll<SVGSVGElement>("svg[data-kubai]:not([data-kubai-motion='off'])")) {
      if (svg.closest(".dock-status-ring, .liquid-option-active-indicator")) continue;
      const name = svg.getAttribute("data-kubai") ?? "";
      const fx = name ? getFx(name) : undefined;
      if (!fx) continue;
      let handle = handles.get(svg);
      if (!handle) {
        handle = attachKubaiMotion(svg, fx);
        handles.set(svg, handle);
      }
      activeHandles.add(handle);
      handle.hover(true);
    }
  };

  const releaseHover = (trigger: HTMLElement | null): void => {
    if (!trigger) return;
    for (const svg of trigger.querySelectorAll<SVGSVGElement>("svg[data-kubai]:not([data-kubai-motion='off'])")) {
      handles.get(svg)?.hover(false);
    }
  };

  const resolveTrigger = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>(TRIGGER_SEL) : null;

  const leaveIfOutside = (cur: HTMLElement | null, related: EventTarget | null): HTMLElement | null => {
    if (!cur || (related instanceof Node && cur.contains(related))) return cur;
    releaseHover(cur);
    return null;
  };

  const onPointerOver = (raw: Event): void => {
    const event = raw as PointerEvent;
    if (event.pointerType && event.pointerType !== "mouse") return;
    const trigger = resolveTrigger(event.target);
    if (!trigger || trigger === activeTrigger) return;
    releaseHover(activeTrigger);
    activeTrigger = trigger;
    triggerPlay(trigger);
  };

  const onPointerOut = (raw: Event): void => {
    activeTrigger = leaveIfOutside(activeTrigger, (raw as PointerEvent).relatedTarget);
  };

  const onFocusIn = (raw: Event): void => {
    const trigger = resolveTrigger(raw.target);
    if (!trigger) return;
    let visible = true;
    try { visible = trigger.matches(":focus-visible"); } catch { visible = true; }
    if (!visible) return;
    if (activeFocusTrigger !== trigger) releaseHover(activeFocusTrigger);
    activeFocusTrigger = trigger;
    triggerPlay(trigger);
  };

  const onFocusOut = (raw: Event): void => {
    activeFocusTrigger = leaveIfOutside(activeFocusTrigger, (raw as FocusEvent).relatedTarget);
  };

  root.addEventListener("pointerover", onPointerOver);
  root.addEventListener("pointerout", onPointerOut);
  root.addEventListener("focusin", onFocusIn);
  root.addEventListener("focusout", onFocusOut);

  return {
    stopAll,
    destroy() {
      stopAll();
      root.removeEventListener("pointerover", onPointerOver);
      root.removeEventListener("pointerout", onPointerOut);
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
    }
  };
}
