import {
  getCachedWebGL2Capability,
  inspectWebGL2Context,
  isReducedMotionPreferred,
  resolveStaticA11yMode,
  setCachedWebGL2Capability,
  type WebGL2Capability
} from "./fallback";
import { getControlShaderSources } from "./upstream/controls/glass/runtime";
import { getEngineShaderSources } from "./upstream/engine";

export { getCachedWebGL2Capability };
export type ShaderPipeline = "runtime" | "engine";
export interface ShaderPrewarmOptions {
  probeWebGL2?: () => WebGL2Capability;
}

interface CompileJob {
  prog: WebGLProgram;
  rt: boolean;
  isMix: boolean;
  done: boolean;
  linked: boolean;
}

interface PendingTimer {
  idle: boolean;
  id: number;
  run: () => void;
}

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

const TRIANGLE = new Float32Array([-1, -1, 3, -1, -1, 3]);
const COMPILE_TIMEOUT_MS = 10_000;
let runtimeReady = false;
let engineReady = false;
let inFlight = false;
let pendingTimer: PendingTimer | null = null;
const subscribers = new Set<symbol>();
const readyListeners: Record<ShaderPipeline, Set<() => void>> = { runtime: new Set(), engine: new Set() };
let activeCleanup: ((completed: boolean) => void) | null = null;

function notifyPipeline(p: ShaderPipeline): void {
  const list = [...readyListeners[p]];
  readyListeners[p].clear();
  for (const cb of list) {
    try { cb(); } catch { /* ignore */ }
  }
}

function clearPendingTimer(): void {
  const t = pendingTimer;
  pendingTimer = null;
  if (!t || typeof window === "undefined") return;
  const win = window as IdleWindow;
  if (t.idle && win.cancelIdleCallback) win.cancelIdleCallback(t.id);
  else clearTimeout(t.id);
}

function loseCanvas(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext | null): void {
  try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* ignore */ }
  canvas.width = canvas.height = 0;
}

function startPrewarmRun(opts: ShaderPrewarmOptions): void {
  pendingTimer = null;
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if ((runtimeReady && engineReady) || inFlight || !subscribers.size) return;
  if (resolveStaticA11yMode() || isReducedMotionPreferred()) return;
  const prior = opts.probeWebGL2 ? opts.probeWebGL2() : getCachedWebGL2Capability();
  if (prior && (!prior.available || prior.software)) return;

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  } catch { gl = null; }
  if (!gl) {
    if (!opts.probeWebGL2) setCachedWebGL2Capability({ available: false, software: false, renderer: "unavailable" });
    return loseCanvas(canvas, null);
  }
  const cap = inspectWebGL2Context(gl);
  if (!opts.probeWebGL2) setCachedWebGL2Capability(cap);
  const ext = cap.software ? null : (gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null);
  if (!ext) return loseCanvas(canvas, gl);

  const ctx = gl;
  const shaders: WebGLShader[] = [];
  const progs: WebGLProgram[] = [];
  const jobs: CompileJob[] = [];
  let tex: WebGLTexture | null = null;
  let vbo: WebGLBuffer | null = null;
  let ubo: WebGLBuffer | null = null;
  let rafId = 0;
  let cleaned = false;
  let listenerBound = false;
  let rtDone = runtimeReady;
  let engDone = engineReady;

  const onLost = (e: Event) => { e.preventDefault(); cleanup(false); };
  const cleanup = (completed: boolean) => {
    if (cleaned) return;
    cleaned = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (listenerBound) { canvas.removeEventListener("webglcontextlost", onLost); listenerBound = false; }
    inFlight = false;
    activeCleanup = null;
    try {
      if (!ctx.isContextLost()) {
        for (const p of progs) ctx.deleteProgram(p);
        for (const s of shaders) ctx.deleteShader(s);
        if (tex) ctx.deleteTexture(tex);
        if (vbo) ctx.deleteBuffer(vbo);
        if (ubo) ctx.deleteBuffer(ubo);
        ctx.flush?.();
      }
    } catch { /* ignore */ }
    loseCanvas(canvas, ctx);
    if (!completed && subscribers.size) {
      if (!rtDone) { rtDone = true; notifyPipeline("runtime"); }
      if (!engDone) { engDone = true; notifyPipeline("engine"); }
    }
  };

  inFlight = true;
  activeCleanup = cleanup;

  const makeJob = (vsSrc: string, fsSrc: string, rt: boolean, isMix: boolean): CompileJob | null => {
    const vs = ctx.createShader(ctx.VERTEX_SHADER);
    if (vs) shaders.push(vs);
    const fs = ctx.createShader(ctx.FRAGMENT_SHADER);
    if (fs) shaders.push(fs);
    const prog = ctx.createProgram();
    if (prog) progs.push(prog);
    if (!vs || !fs || !prog) return null;
    ctx.shaderSource(vs, vsSrc);
    ctx.compileShader(vs);
    ctx.shaderSource(fs, fsSrc);
    ctx.compileShader(fs);
    ctx.attachShader(prog, vs);
    ctx.attachShader(prog, fs);
    if (rt) { ctx.bindAttribLocation(prog, 0, "aPos"); ctx.bindAttribLocation(prog, 1, "aUv"); }
    else if (isMix) ctx.bindAttribLocation(prog, 0, "a");
    ctx.linkProgram(prog);
    return { prog, rt, isMix, done: false, linked: false };
  };

  const drawTiny = (j: CompileJob) => {
    if (ctx.isContextLost()) return;
    ctx.viewport(0, 0, 1, 1);
    ctx.useProgram(j.prog);
    if (j.rt) {
      const bi = ctx.getUniformBlockIndex(j.prog, "Lens");
      if (bi !== 0xffffffff && bi >= 0) {
        ctx.uniformBlockBinding(j.prog, bi, 0);
        const sz = Math.max(16, Number(ctx.getActiveUniformBlockParameter(j.prog, bi, ctx.UNIFORM_BLOCK_DATA_SIZE)) || 512);
        ubo ??= ctx.createBuffer();
        if (ubo) {
          ctx.bindBufferBase(ctx.UNIFORM_BUFFER, 0, ubo);
          ctx.bufferData(ctx.UNIFORM_BUFFER, new Uint8Array(sz), ctx.DYNAMIC_DRAW);
        }
      }
      ctx.enableVertexAttribArray(1);
      ctx.vertexAttribPointer(1, 2, ctx.FLOAT, false, 0, 0);
    } else ctx.disableVertexAttribArray?.(1);
    if (vbo) ctx.drawArrays(ctx.TRIANGLES, 0, 3);
  };

  let deadline = 0;
  const poll = () => {
    rafId = 0;
    if (cleaned) return;
    try {
      if (ctx.isContextLost() || !subscribers.size || performance.now() >= deadline) return cleanup(false);
      for (const j of jobs) {
        if (j.done || !ctx.getProgramParameter(j.prog, ext.COMPLETION_STATUS_KHR)) continue;
        j.done = true;
        if (ctx.getProgramParameter(j.prog, ctx.LINK_STATUS)) {
          j.linked = true;
          drawTiny(j);
          if (!j.isMix) ctx.flush?.();
        }
        if (j.rt && !rtDone) {
          if (j.linked) runtimeReady = true;
          rtDone = true;
          notifyPipeline("runtime");
        }
      }
      const engJobs = jobs.filter((j) => !j.rt);
      if (!engDone && engJobs.every((j) => j.done)) {
        if (engJobs.some((j) => !j.isMix && j.linked)) engineReady = true;
        engDone = true;
        notifyPipeline("engine");
      }
      if (jobs.every((j) => j.done)) return cleanup(true);
      rafId = requestAnimationFrame(poll);
    } catch { cleanup(false); }
  };

  try {
    canvas.addEventListener("webglcontextlost", onLost, { once: true });
    listenerBound = true;
    const cSrc = getControlShaderSources();
    const eSrc = getEngineShaderSources();
    if (!runtimeReady) {
      const j = makeJob(cSrc.vertex, cSrc.fragment, true, false);
      if (j) jobs.push(j);
    }
    if (!engineReady) {
      const jm = makeJob(eSrc.vertex, eSrc.mix, false, true);
      const je = makeJob(eSrc.vertex, eSrc.fragment, false, false);
      if (jm) jobs.push(jm);
      if (je) jobs.push(je);
    }
    tex = ctx.createTexture();
    if (tex) {
      ctx.activeTexture(ctx.TEXTURE0);
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR_MIPMAP_LINEAR);
      ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, 1, 1, 0, ctx.RGBA, ctx.UNSIGNED_BYTE, new Uint8Array(4));
      ctx.generateMipmap(ctx.TEXTURE_2D);
    }
    vbo = ctx.createBuffer();
    if (vbo) {
      ctx.bindBuffer(ctx.ARRAY_BUFFER, vbo);
      ctx.bufferData(ctx.ARRAY_BUFFER, TRIANGLE, ctx.STATIC_DRAW);
      ctx.enableVertexAttribArray(0);
      ctx.vertexAttribPointer(0, 2, ctx.FLOAT, false, 0, 0);
    }
    if (!jobs.length) return cleanup(true);
    deadline = performance.now() + COMPILE_TIMEOUT_MS;
    rafId = requestAnimationFrame(poll);
  } catch {
    cleanup(false);
  }
}

export function scheduleShaderPrewarm(opts: ShaderPrewarmOptions = {}): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => {};
  if (resolveStaticA11yMode() || isReducedMotionPreferred() || (runtimeReady && engineReady)) return () => {};
  const token = Symbol();
  subscribers.add(token);
  if (!inFlight && !pendingTimer) {
    const win = window as IdleWindow;
    const run = () => startPrewarmRun(opts);
    pendingTimer = win.requestIdleCallback
      ? { idle: true, id: win.requestIdleCallback(run, { timeout: 250 }), run }
      : { idle: false, id: window.setTimeout(run, 150), run };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscribers.delete(token);
    if (!subscribers.size) { clearPendingTimer(); activeCleanup?.(false); }
  };
}

export function kickPrewarmNow(): void {
  const t = pendingTimer;
  if (!t) return;
  clearPendingTimer();
  t.run();
}

export const isPipelineInFlight = (p: ShaderPipeline): boolean => inFlight && !(p === "runtime" ? runtimeReady : engineReady);
export const isPipelineWarm = (p: ShaderPipeline): boolean => (p === "runtime" ? runtimeReady : engineReady);
export function onPipelineReady(p: ShaderPipeline, cb: () => void): () => void {
  readyListeners[p].add(cb);
  return () => { readyListeners[p].delete(cb); };
}

export function resetShaderPrewarmForTest(): void {
  clearPendingTimer();
  subscribers.clear();
  activeCleanup?.(false);
  readyListeners.runtime.clear();
  readyListeners.engine.clear();
  runtimeReady = engineReady = inFlight = false;
}
