// One shared WebGL2 context draws every glass control and copies the result into each control's
// own <canvas>, so a page full of controls never runs into the browser's GPU context limit.
//
// A view supplies its scene as two Canvas2D layers — `bg` (what sits beneath the
// glass: tracks, fills, labels) and `fg` (crisp content above it) — plus one lens in
// design units. The lens shader is a port of the hero slider's glass pass.
//
// Plain WebGL2, no dependencies. It was written on three.js (WebGPURenderer on its WebGL
// backend, the shader as a TSL node graph), and this draws the same pixels: FRAGMENT is the GLSL
// three made of that graph, statement for statement, with its variables given names.
import { getDeepActiveElement, HANDED_ON, LIGHT, stepSpring, type Spring } from '../../engine'
import { resetDrawCache, setFontSource } from './draw'
import type { LensState } from './physics'
import { glassTokens, hexToRgb, type GlassThemeName, type GlassTokens } from './tokens'

export type ScopedGlassRuntimeOptions = {
  shadowRoot?: ShadowRoot | null
  scopeRoot?: HTMLElement | null
  themeRoot?: HTMLElement | null
  getTheme?: () => GlassThemeName
  resolveColor?: (css: string) => [number, number, number, number]
}

export type GlassRuntime = {
  createView: (canvas: HTMLCanvasElement, spec: () => GlassViewSpec) => Promise<GlassViewHandle>
  createViewSync: (canvas: HTMLCanvasElement, spec: () => GlassViewSpec) => GlassViewHandle
  dispose: () => void
  isAlive: () => boolean
  isDisposed: () => boolean
  getAbortSignal: () => AbortSignal
  getCanvas: () => HTMLCanvasElement
}

export type GlassViewSpec = {
  /** Canvas size in CSS px. */
  width: number
  height: number
  /** Optional CSS offset relative to the host (px). */
  left?: number
  top?: number
  /** CSS px per design unit. */
  unit: number
  /** Advance animation; return true while anything still moves. */
  step?: (dt: number, reducedMotion: boolean) => boolean
  /** Paint both layers (contexts are cleared and scaled to CSS px) and return the lens. */
  draw: (bg: CanvasRenderingContext2D, fg: CanvasRenderingContext2D, tokens: GlassTokens, theme: GlassThemeName) => LensState
  /** 1 = foreground hides inside the clear lens so the refracted backdrop shows (segmented labels). */
  fgUnderLens?: number
  /** Rim highlight leans toward the cursor. Off = fixed studio lighting. */
  cursorLight?: boolean
  /** Redraw every frame even while nothing moves (the naive loop the site's demo compares against). */
  alwaysRender?: boolean
}

/** Running totals for one view: GPU passes and main-thread time spent in them. */
export type GlassViewStats = { renders: number; ms: number }

export type GlassViewHandle = {
  invalidate: () => void
  dispose: () => void
  stats: () => GlassViewStats
}

const SHADER_DPR_REF = 2.27 // device px per design unit of the hero slider on a typical laptop

type View = {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  spec: () => GlassViewSpec
  bgCanvas: HTMLCanvasElement
  fgCanvas: HTMLCanvasElement
  bgTex: WebGLTexture | null
  fgTex: WebGLTexture | null
  u: ReturnType<typeof createUniforms>
  devW: number
  devH: number
  dpr: number
  dirty: boolean
  visible: boolean
  surface: string
  /** Last lens centre in design units, for aiming the cursor light. */
  lensX: number
  lensY: number
  /** Where the cursor light last pointed, in half degrees (9999 = nowhere yet). */
  aim: number
  /** Last lens half size in design units, as drawn (0 while it is hidden). */
  lensHx: number
  lensHy: number
  /** Pointer light (LIGHT in engine.ts): how bright, where from the lens centre (CSS px), and why. */
  light: { glow: Spring; x: number; y: number; press: boolean; key: boolean }
  renders: number
  renderMs: number
}

type Vec2 = [number, number]
type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** What a view last asked the shader for. Lengths are in design units unless they say otherwise. */
function createUniforms() {
  return {
    size: [1, 1] as Vec2,
    unit: 1,
    devicePx: 1,
    blurShift: 0,
    center: [0, 0] as Vec2,
    half: [1, 1] as Vec2,
    radius: 1,
    bevel: 1,
    refract: 0,
    mag: 0,
    disp: 0,
    blurC: 0.35,
    blurE: 2.2,
    frost: 0,
    rim: 0.55,
    caustic: 0.08,
    inner: 0.1,
    topRefl: 0.3,
    shOp: 0.12,
    shSoft: 34,
    shOff: 22,
    stretch: [1, 1] as Vec2,
    shift: [0, 0] as Vec2,
    frostCenter: [0.98, 0.98, 0.99] as Vec3,
    frostEdge: [0.89, 0.89, 0.91] as Vec3,
    surface: [0.87, 0.87, 0.89] as Vec3,
    lensOn: 1,
    // Cursor light: direction from the lens to the pointer and its fade-in amount.
    lightDir: [0, -1] as Vec2,
    lightMix: 0,
    // Pointer light: its centre from the lens centre and its radius (design units), and how white.
    light: [0, 0, 1, 0] as Vec4,
    fgHide: 0,
  }
}

// The quad three's PlaneGeometry drew: two triangles that meet on the same diagonal, each corner
// with its place in the layers (v = 1 at the top).
const QUAD = new Float32Array([-1, 1, 0, 1, -1, -1, 0, 0, 1, 1, 1, 1, -1, -1, 0, 0, 1, -1, 1, 0, 1, 1, 1, 1])

const VERTEX = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

// Hero slider constants (params.ts), as they stand in the shader: centre flatness 1.4 (its
// inverse, 0.7142857142857143), normal strength 42, edge distortion 1.6, fresnel power 6, rim
// width 1.1. The engine darkens linear colour; on sRGB values the same factor is k^(1 / 2.2),
// the 0.45454545454545453 below. q… is the rounded box's distance, written out where it is used:
// ( length( max( q, 0 ) ) + min( max( q.x, q.y ), 0 ) ) - radius.
//
// Do not tidy this source. A GPU's compiler rounds by the shape of an expression: the same maths
// in helper functions, or the values as plain uniforms and not a block, came out one level of
// colour off in a few pixels of every thousand controls. As it stands it matches three's output
// on every pixel. (No backtick may appear in it: it is a template string.)
//
// Two things were changed in it since, both where GLSL leaves the result undefined and some GPUs
// answer with a stray pixel: a squared value goes through abs() first (pow() of a negative base),
// and the slope under sdfDir is not normalized where it is ( 0, 0 ). On a GPU that drew them right
// the pixels are the same. perf/glsl/check.mjs finds such places.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout( std140 ) uniform Lens {
  vec2 uSize;
  float uUnit;
  vec2 uCenter;
  vec2 uStretch;
  vec2 uHalf;
  float uRadius;
  float uBevel;
  float uRefract;
  vec2 uShift;
  float uMag;
  float uDisp;
  float uBlurC;
  float uBlurE;
  float uBlurShift;
  vec3 uSurface;
  float uTopRefl;
  vec3 uFrostCenter;
  vec3 uFrostEdge;
  float uFrost;
  float uInner;
  vec2 uLightDir;
  float uLightMix;
  float uDevicePx;
  float uRim;
  float uCaustic;
  vec4 uLight;
  float uLensOn;
  float uFgHide;
  float uShSoft;
  float uShOff;
  float uShOp;
};
uniform sampler2D uBack;
uniform sampler2D uFront;

in vec2 vUv;
out vec4 outColor;

vec2 px;
vec2 p;
vec2 st;
vec2 stBack;
vec4 baseTexel;
vec4 base;
vec2 local;
vec2 q;
float dist;
vec2 qH;
float h;
vec2 qHx;
vec2 qHy;
vec3 normal;
float depth;
float edge;
vec2 qDx;
vec2 qDy;
vec2 sdfSlope;
vec2 sdfDir;
vec2 refr;
vec2 origin;
vec2 magnified;
vec2 atG;
vec2 uvG;
float disp;
vec2 atR;
vec2 uvR;
vec2 stR;
float lod;
vec4 texelR;
vec2 uvGreen;
vec2 stG;
vec4 texelG;
vec2 atB;
vec2 uvB;
vec2 stB;
vec4 texelB;
vec3 glass;
float nx;
float up;
float left;
float right;
float down;
float lightCos;
float facing;
vec3 rimCol;
float away;
float lean;
float rimW;
float aa;
float mask;
vec2 stFg;
vec2 stFront;
vec4 fgTexel;
vec4 fg;
vec2 qNear;
vec2 qFar;
float keep;
vec4 col;

void main() {
  px = ( vec2( vUv.x, ( 1.0 - vUv.y ) ) * uSize );
  p = ( px / vec2( uUnit ) );
  st = vec2( vUv.x, vUv.y );
  stBack = st;
  baseTexel = texture( uBack, stBack );
  base = baseTexel;

  // The lens: this pixel from its centre, and how far outside its edge (negative inside)
  local = ( ( p - uCenter ) / uStretch );
  q = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  dist = ( ( length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) ) - uRadius );

  // Surface normal from the bevel height field (0 at the rim, 1 across the flat middle)
  qH = ( ( abs( local ) - uHalf ) + vec2( uRadius ) );
  h = sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qH, 0.0 ) ) + min( max( qH.x, qH.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) );
  qHx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qHy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  normal = normalize( vec3( ( - ( ( vec2( ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHx, 0.0 ) ) + min( max( qHx.x, qHx.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ), ( sqrt( ( 1.0 - pow( ( 1.0 - pow( clamp( ( ( - ( ( length( max( qHy, 0.0 ) ) + min( max( qHy.x, qHy.y ), 0.0 ) ) - uRadius ) ) / uBevel ), 0.0, 1.0 ), 0.7142857142857143 ) ), 2.0 ) ) ) - h ) ) / vec2( 1.25 ) ) * vec2( 42.0 ) ) ), 1.0 ) );
  depth = clamp( ( 1.0 - h ), 0.0, 1.0 );
  edge = smoothstep( ( uBevel * 0.35 ), 0.0, ( - dist ) );
  qDx = ( ( abs( ( local + vec2( 1.25, 0.0 ) ) ) - uHalf ) + vec2( uRadius ) );
  qDy = ( ( abs( ( local + vec2( 0.0, 1.25 ) ) ) - uHalf ) + vec2( uRadius ) );
  // On the diagonal of a box's flat middle a step to either side leaves the distance as it was:
  // the slope is ( 0, 0 ), and normalize() of that is not a number, which some GPUs draw as a
  // stray pixel. There the glass is flat, so it faces nowhere. Every other pixel is as it was.
  sdfSlope = vec2( ( ( ( length( max( qDx, 0.0 ) ) + min( max( qDx.x, qDx.y ), 0.0 ) ) - uRadius ) - dist ), ( ( ( length( max( qDy, 0.0 ) ) + min( max( qDy.x, qDy.y ), 0.0 ) ) - uRadius ) - dist ) );
  sdfDir = ( dot( sdfSlope, sdfSlope ) > 0.0 ) ? normalize( sdfSlope ) : vec2( 0.0 );

  // Refraction with chromatic dispersion; the layers are read where nothing was drawn as the
  // surface the control sits on
  refr = ( - ( ( sdfDir * vec2( uRefract ) ) * vec2( pow( edge, 1.6 ) ) ) );
  origin = ( uCenter + uShift );
  magnified = ( local * vec2( ( 1.0 / ( ( uMag * h ) + 1.0 ) ) ) );
  atG = ( ( ( origin + magnified ) + refr ) * vec2( uUnit ) );
  uvG = clamp( vec2( ( atG.x / uSize.x ), ( 1.0 - ( atG.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  disp = ( uDisp * 0.35 );
  atR = ( ( ( origin + magnified ) + ( refr * vec2( ( disp + 1.0 ) ) ) ) * vec2( uUnit ) );
  uvR = clamp( vec2( ( atR.x / uSize.x ), ( 1.0 - ( atR.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stR = uvR;
  lod = max( ( mix( uBlurC, uBlurE, pow( edge, 1.3 ) ) + uBlurShift ), 0.0 );
  texelR = textureLod( uBack, stR, lod );
  uvGreen = uvG;
  stG = uvGreen;
  texelG = textureLod( uBack, stG, lod );
  atB = ( ( ( origin + magnified ) + ( refr * vec2( ( 1.0 - disp ) ) ) ) * vec2( uUnit ) );
  uvB = clamp( vec2( ( atB.x / uSize.x ), ( 1.0 - ( atB.y / uSize.y ) ) ), vec2( 0.0005, 0.0005 ), vec2( 0.9995, 0.9995 ) );
  stB = uvB;
  texelB = textureLod( uBack, stB, lod );
  glass = vec3( ( texelR.xyz + ( vec3( ( 1.0 - texelR.w ) ) * uSurface ) ).x, ( texelG.xyz + ( vec3( ( 1.0 - texelG.w ) ) * uSurface ) ).y, ( texelB.xyz + ( vec3( ( 1.0 - texelB.w ) ) * uSurface ) ).z );

  // Top reflection
  nx = ( local.x / uHalf.x );
  glass = ( glass * pow( clamp( ( vec3( 1.0 ) - ( vec3( 1.0, 1.0, 0.72 ) * vec3( ( ( ( ( smoothstep( 0.75, -0.05, ( local.y / uHalf.y ) ) * ( ( nx * -0.12 ) + 1.0 ) ) * uTopRefl ) * 0.6 ) + 0.02 ) ) ) ), vec3( 0.0 ), vec3( 1.0 ) ), vec3( 0.45454545454545453 ) ) );

  // Frosted resting state
  glass = mix( glass, mix( uFrostCenter, uFrostEdge, pow( depth, 1.6 ) ), uFrost );

  // Inner shading
  up = clamp( ( - sdfDir.y ), 0.0, 1.0 );
  left = clamp( ( - sdfDir.x ), 0.0, 1.0 );
  right = clamp( sdfDir.x, 0.0, 1.0 );
  down = clamp( sdfDir.y, 0.0, 1.0 );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.19 ), ( uBevel * -0.024 ), dist ) * ( ( ( up + ( left * 0.6 ) ) + ( right * 0.3 ) ) + ( down * 0.15 ) ) ) * uInner ) * 2.2 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( smoothstep( ( uBevel * -0.73 ), ( uBevel * -0.13 ), dist ) * left ) * uInner ) * 2.0 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );
  glass = ( glass * vec3( pow( clamp( ( 1.0 - ( ( ( exp( ( - pow( abs( ( ( dist + ( uBevel * 0.45 ) ) / ( uBevel * 0.26 ) ) ), 2.0 ) ) ) * ( ( ( ( right * 0.9 ) + ( up * 0.5 ) ) + ( left * 0.4 ) ) + ( down * 0.3 ) ) ) * uInner ) * 1.5 ) ), 0.0, 1.0 ), 0.45454545454545453 ) ) );

  // Rim light + fresnel. With a pointer on the page the rim faces the cursor instead: a bright
  // lit side and a faint cool bounce on the far side, so the highlight drifts a little as the
  // cursor moves. Only lean the fixed studio lighting toward the cursor (0.4): a full swing
  // reads as fake.
  lightCos = dot( sdfDir, uLightDir );
  facing = clamp( lightCos, 0.0, 1.0 );
  rimCol = mix( vec3( 1.0, 1.0, 1.0 ), mix( vec3( 0.82, 0.9, 1.08 ), vec3( 1.2, 0.95, 0.78 ), smoothstep( 0.1, -0.5, nx ) ), ( down * 0.6 ) );
  away = clamp( ( - lightCos ), 0.0, 1.0 );
  lean = ( uLightMix * 0.4 );
  rimCol = mix( rimCol, vec3( 0.12, 0.6, 1.2 ), ( mix( left, away, lean ) * 0.85 ) );
  rimW = max( ( uDevicePx * 1.1 ), 1.0 );
  glass = ( glass + ( rimCol * vec3( ( ( ( smoothstep( ( rimW * 1.6 ), 0.0, abs( ( dist + ( rimW * 1.8 ) ) ) ) * mix( ( ( ( ( pow( right, 2.0 ) * exp( ( - pow( abs( ( local.y / 30.0 ) ), 2.0 ) ) ) ) * 0.9 ) + ( pow( down, 2.0 ) * 0.2 ) ) + ( pow( left, 2.0 ) * 0.55 ) ), ( ( pow( facing, 2.0 ) * 0.9 ) + ( pow( away, 2.0 ) * 0.55 ) ), lean ) ) * uRim ) + ( ( pow( clamp( ( 1.0 - normal.z ), 0.0, 1.0 ), 6.0 ) * mix( right, facing, lean ) ) * 0.02 ) ) ) ) );

  // Caustic
  glass = ( glass + ( vec3( 1.0, 0.92, 0.86 ) * vec3( ( ( smoothstep( 0.72, 0.98, depth ) * down ) * uCaustic ) ) ) );

  // Pointer light (LIGHT in engine.ts): white laid over the glass, strongest under the
  // pointer and falling off evenly to nothing at its radius.
  glass = mix( glass, vec3( 1.0, 1.0, 1.0 ), ( uLight.w * max( ( 1.0 - ( length( ( ( p - uCenter ) - uLight.xy ) ) / max( uLight.z, 0.001 ) ) ), 0.0 ) ) );

  // The edge of the lens, one pixel soft
  aa = max( fwidth( dist ), 0.0001 );
  mask = ( smoothstep( aa, ( - aa ), dist ) * uLensOn );

  // Foreground layer on top (optionally hidden inside the clear lens)
  stFg = vec2( vUv.x, vUv.y );
  stFront = stFg;
  fgTexel = texture( uFront, stFront );
  fg = ( fgTexel * vec4( ( 1.0 - ( ( mask * ( 1.0 - uFrost ) ) * uFgHide ) ) ) );

  // Glass drop shadow (tight + ambient), kept close to the glass and faded at the canvas border
  qNear = ( ( abs( ( local - vec2( 0.0, uShOff ) ) ) - uHalf ) + vec2( uRadius ) );
  qFar = ( ( abs( ( local - vec2( 0.0, ( uShOff * 1.6 ) ) ) ) - uHalf ) + vec2( uRadius ) );
  keep = pow( clamp( ( 1.0 - ( ( clamp( ( ( ( ( ( 1.0 - smoothstep( -6.0, uShSoft, ( ( length( max( qNear, 0.0 ) ) + min( max( qNear.x, qNear.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) + ( ( 1.0 - smoothstep( -10.0, ( uShSoft * 1.5 ), ( ( length( max( qFar, 0.0 ) ) + min( max( qFar.x, qFar.y ), 0.0 ) ) - uRadius ) ) ) * uShOp ) ) * ( ( smoothstep( -0.1, 0.9, ( local.y / uHalf.y ) ) * 0.92 ) + 0.08 ) ) * smoothstep( -4.0, 14.0, dist ) ), 0.0, 0.85 ) * smoothstep( 0.0, 14.0, min( min( px.x, px.y ), min( ( uSize.x - px.x ), ( uSize.y - px.y ) ) ) ) ) * uLensOn ) ), 0.0, 1.0 ), 0.45454545454545453 );

  // Outside the lens the backdrop under its shadow, inside it the glass, and the foreground over both
  col = ( fg + ( mix( vec4( ( base.xyz * vec3( keep ) ), ( base.w + ( ( 1.0 - base.w ) * ( 1.0 - keep ) ) ) ), vec4( clamp( glass, vec3( 0.0 ), vec3( 1.0 ) ), 1.0 ), mask ) * vec4( ( 1.0 - fg.w ) ) ) );
  outColor = max( vec4( col.xyz, col.w ), 0.0 );
}
`

/** The members of the shader's Lens block, as createUniforms() names them. */
const UNIFORMS = ['uSize', 'uUnit', 'uCenter', 'uStretch', 'uHalf', 'uRadius', 'uBevel', 'uRefract', 'uShift', 'uMag', 'uDisp', 'uBlurC', 'uBlurE', 'uBlurShift', 'uSurface', 'uTopRefl', 'uFrostCenter', 'uFrostEdge', 'uFrost', 'uInner', 'uLightDir', 'uLightMix', 'uDevicePx', 'uRim', 'uCaustic', 'uLight', 'uLensOn', 'uFgHide', 'uShSoft', 'uShOff', 'uShOp'] as const

function makeLayer() {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 2
  return canvas
}

const eventTarget = (e: Event): EventTarget | null =>
  (typeof e.composedPath === 'function' ? e.composedPath()[0] : null) ?? e.target

function parseRgbString(css: string): Vec3 | null {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(css.trim())
  if (!m) return null
  return [
    Math.min(1, Math.max(0, Number(m[1]) / 255)),
    Math.min(1, Math.max(0, Number(m[2]) / 255)),
    Math.min(1, Math.max(0, Number(m[3]) / 255)),
  ]
}

function themeOf(el: HTMLElement, options: ScopedGlassRuntimeOptions): GlassThemeName {
  // The nearest data-theme wins; otherwise injected theme getter or themeRoot (never host <html>).
  const scoped = el.closest('[data-theme]')?.getAttribute('data-theme')
  if (scoped) return scoped === 'dark' ? 'dark' : 'light'
  if (options.getTheme) return options.getTheme()
  const rootTheme = options.themeRoot?.getAttribute('data-theme')
  if (rootTheme) return rootTheme === 'dark' ? 'dark' : 'light'
  return 'dark'
}

function setVec3(u: Vec3, hex: string) {
  const [r, g, b] = hexToRgb(hex)
  u[0] = r
  u[1] = g
  u[2] = b
}

function addMediaChange(mql: MediaQueryList, fn: () => void, signal: AbortSignal, once = false) {
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', fn, { once, signal })
  }
}

function watchDpr(onChange: () => void, signal: AbortSignal) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function' || signal.aborted) return
  const dpr = window.devicePixelRatio || 1
  const mql = window.matchMedia(`(resolution: ${dpr}dppx)`)
  const handle = () => {
    if (signal.aborted) return
    onChange()
    watchDpr(onChange, signal)
  }
  addMediaChange(mql, handle, signal, true)
}

function createRuntime(options: ScopedGlassRuntimeOptions = {}): GlassRuntime | null {
  if (typeof document === 'undefined') return null
  const glCanvas = document.createElement('canvas')
  const context = glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
  if (!context) return null
  const gl = context
  const ac = new AbortController()
  const signal = ac.signal
  const maxTex = Math.min(Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096, 4096)
  const parallelCompile = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null
  if (options.scopeRoot) setFontSource(options.scopeRoot)
  let glW = 0
  let glH = 0
  let vs: WebGLShader | null = null
  let fs: WebGLShader | null = null
  let program: WebGLProgram | null = null
  let quadBuffer: WebGLBuffer | null = null
  let uboBuffer: WebGLBuffer | null = null
  let disposed = false
  let programState: 'idle' | 'compiling' | 'ready' | 'failed' = 'idle'
  let compileDeadline = 0
  const COMPILE_TIMEOUT_MS = 10_000
  /** Where each member of the Lens block starts, in floats, and the block as it is sent. */
  let at: Record<(typeof UNIFORMS)[number], number> = Object.fromEntries(UNIFORMS.map((name) => [name, 0])) as Record<(typeof UNIFORMS)[number], number>
  let block = new Float32Array(0)
  /** False between a lost context and its return: nothing is drawn. */
  let alive = false

  const clearGlObjects = () => {
    if (!gl.isContextLost()) {
      if (program) gl.deleteProgram(program)
      if (vs) gl.deleteShader(vs)
      if (fs) gl.deleteShader(fs)
      if (quadBuffer) gl.deleteBuffer(quadBuffer)
      if (uboBuffer) gl.deleteBuffer(uboBuffer)
    }
    program = null
    vs = null
    fs = null
    quadBuffer = null
    uboBuffer = null
  }

  const finalizeProgram = (): boolean => {
    if (!vs || !fs || !program) {
      clearGlObjects()
      programState = 'failed'
      return false
    }
    // A shader's own status is asked for only when linking fails (as in engine.ts).
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (gl.isContextLost()) {
        programState = 'idle'
        return false
      }
      for (const sh of [vs, fs]) if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.warn('[liquid-glass] control shader failed to compile', gl.getShaderInfoLog(sh))
      clearGlObjects()
      programState = 'failed'
      return false
    }
    gl.useProgram(program)
    quadBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8)
    const lens = gl.getUniformBlockIndex(program, 'Lens')
    gl.uniformBlockBinding(program, lens, 0)
    const indices = gl.getUniformIndices(program, [...UNIFORMS])
    if (!indices) {
      clearGlObjects()
      programState = 'failed'
      return false
    }
    const offsets: number[] = gl.getActiveUniforms(program, indices, gl.UNIFORM_OFFSET)
    at = Object.fromEntries(UNIFORMS.map((name, i) => [name, offsets[i] / 4])) as typeof at
    block = new Float32Array(gl.getActiveUniformBlockParameter(program, lens, gl.UNIFORM_BLOCK_DATA_SIZE) / 4)
    uboBuffer = gl.createBuffer()
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, uboBuffer)
    gl.bufferData(gl.UNIFORM_BUFFER, block.byteLength, gl.DYNAMIC_DRAW)
    gl.uniform1i(gl.getUniformLocation(program, 'uBack'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'uFront'), 1)
    // The glass is opaque where it draws and the canvas is see-through elsewhere: nothing blends.
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    // The layers are 2D canvases: top row at v = 1, colour already multiplied by alpha, untouched.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    programState = 'ready'
    return true
  }

  /** The program, the quad and the state every draw shares. Again after a lost context comes back. */
  function setUp() {
    clearGlObjects()
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)
      if (!sh) return null
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      return sh
    }
    vs = compile(gl.VERTEX_SHADER, VERTEX)
    fs = compile(gl.FRAGMENT_SHADER, FRAGMENT)
    program = gl.createProgram()
    if (!vs || !fs || !program) {
      clearGlObjects()
      programState = 'failed'
      return false
    }
    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.bindAttribLocation(program, 0, 'aPos')
    gl.bindAttribLocation(program, 1, 'aUv')
    gl.linkProgram(program)
    if (parallelCompile) {
      compileDeadline = performance.now() + COMPILE_TIMEOUT_MS
      programState = 'compiling'
      return true
    }
    return finalizeProgram()
  }
  alive = setUp()
  if (!alive) {
    clearGlObjects()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    glCanvas.width = 0
    glCanvas.height = 0
    return null
  }

  /** Uploads a layer into its texture (made on first use), the backdrop with its mipmaps for the blur. */
  function upload(tex: WebGLTexture | null, unit: number, layer: HTMLCanvasElement, mipmapped: boolean) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    if (!tex) {
      tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    } else gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layer)
    if (mipmapped) gl.generateMipmap(gl.TEXTURE_2D)
    return tex
  }

  const views = new Set<View>()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  // The loop runs only while a control moves, a view is dirty or the cursor light changes;
  // at rest it stops completely, and whatever can change a control wakes it.
  let raf = 0
  const wake = () => {
    if (!raf && !disposed) raf = requestAnimationFrame(tick)
  }

  // A lost context takes the program and every texture with it. When it comes back they are
  // made again and every view is drawn again; until then the canvases keep their last picture.
  glCanvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault()
      alive = false
      programState = 'idle'
    },
    { signal },
  )
  glCanvas.addEventListener(
    'webglcontextrestored',
    () => {
      if (disposed) return
      for (const v of views) {
        v.bgTex = v.fgTex = null
        v.dirty = true
      }
      glW = glCanvas.width
      glH = glCanvas.height
      if (!setUp()) {
        dispose()
        return
      }
      alive = true
      wake()
    },
    { signal },
  )

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          for (const entry of entries) {
            for (const v of views) {
              if (v.canvas === entry.target) {
                v.visible = entry.isIntersecting
                if (v.visible) v.dirty = true
              }
            }
          }
          wake()
        })
      : null
  // Theme switches on themeRoot re-render every view (never observe host documentElement subtree).
  const themeChanged = () => {
    views.forEach((v) => {
      v.surface = ''
      v.dirty = true
    })
    wake()
  }
  const themeObserver =
    options.themeRoot && typeof MutationObserver === 'function' ? new MutationObserver(themeChanged) : null
  if (themeObserver && options.themeRoot) {
    themeObserver.observe(options.themeRoot, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    })
  }
  watchDpr(themeChanged, signal)

  function resizeLayers(v: View, spec: GlassViewSpec) {
    const st = v.canvas.style
    const wCss = `${spec.width}px`
    const hCss = `${spec.height}px`
    if (st.width !== wCss) st.width = wCss
    if (st.height !== hCss) st.height = hCss
    if (spec.left !== undefined) {
      const lCss = `${spec.left}px`
      if (st.left !== lCss) st.left = lCss
    }
    if (spec.top !== undefined) {
      const tCss = `${spec.top}px`
      if (st.top !== tCss) st.top = tCss
    }
    if (st.maxWidth !== 'none') st.maxWidth = 'none'
    const rawDpr = Math.min(window.devicePixelRatio || 1, 2)
    const rawW = Math.max(2, Math.round(spec.width * rawDpr))
    const rawH = Math.max(2, Math.round(spec.height * rawDpr))
    const scale = Math.min(1, maxTex / rawW, maxTex / rawH)
    const dpr = rawDpr * scale
    const devW = Math.min(maxTex, Math.max(2, Math.round(rawW * scale)))
    const devH = Math.min(maxTex, Math.max(2, Math.round(rawH * scale)))
    if (devW === v.devW && devH === v.devH && dpr === v.dpr) return
    v.devW = devW
    v.devH = devH
    v.dpr = dpr
    v.canvas.width = devW
    v.canvas.height = devH
    for (const c of [v.bgCanvas, v.fgCanvas]) {
      c.width = devW
      c.height = devH
    }
  }

  // Cursor light, shared by every view. `mix` fades in on the first move and out when the
  // pointer leaves the window, so touch-only or idle pages keep the original fixed lighting.
  const pointer = { x: 0, y: 0, active: false, moved: false, mix: 0 }
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
      pointer.moved = true
      wake()
    },
    { passive: true, signal },
  )
  // Scrolling moves the controls under a still cursor (listen inside shadowRoot and window).
  const onScroll = () => {
    pointer.moved = true
    wake()
  }
  if (options.shadowRoot) {
    options.shadowRoot.addEventListener('scroll', onScroll, { passive: true, capture: true, signal })
  }
  window.addEventListener('scroll', onScroll, { passive: true, capture: true, signal })
  const onPointerLeave = () => {
    pointer.active = false
    pointer.moved = true
    wake()
  }
  document.documentElement.addEventListener('pointerleave', onPointerLeave, { signal })
  options.scopeRoot?.addEventListener('pointerleave', onPointerLeave, { signal })
  // A control answers a press by writing to the refs its `step` reads, and tells no one:
  // any press or release on the page starts the loop, which stops again if nothing moved.
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerout'] as const) {
    window.addEventListener(type, wake, { passive: true, capture: true, signal })
  }

  // Pointer light (LIGHT in engine.ts), as the kit's own engine does it: a held pointer (or
  // Space / Enter on the focused control) lights the glass where the press landed, and the light
  // stays at that point of the glass until it lets go. It follows nothing.
  const beam = { x: 0, y: 0, over: null as EventTarget | null, id: -1 }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!LIGHT.on || e.pointerId !== beam.id) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = eventTarget(e)
    },
    { passive: true, capture: true, signal },
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!LIGHT.on || e.button !== 0 || HANDED_ON.has(e)) return
      beam.x = e.clientX
      beam.y = e.clientY
      beam.over = eventTarget(e)
      beam.id = e.pointerId
    },
    { passive: true, capture: true, signal },
  )
  const lift = (e: PointerEvent) => {
    if (e.pointerId !== beam.id) return
    beam.id = -1
    for (const v of views) v.light.press = false
  }
  window.addEventListener('pointerup', lift, { passive: true, capture: true, signal })
  window.addEventListener('pointercancel', lift, { passive: true, capture: true, signal })
  const key = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    const down = e.type === 'keydown'
    if (down && (!LIGHT.on || e.repeat)) return
    const focused = getDeepActiveElement(options.shadowRoot)
    for (const v of views) {
      const host = v.canvas.parentElement
      const held = down && !!focused && !!host && (host.contains(focused) || focused.contains(host))
      if (held && !v.light.key && !v.light.press) v.light.x = v.light.y = 0
      v.light.key = held
    }
    wake()
  }
  window.addEventListener('keydown', key, { capture: true, signal })
  window.addEventListener('keyup', key, { capture: true, signal })
  window.addEventListener(
    'focusout',
    () => {
      for (const v of views) v.light.key = false
      wake()
    },
    { capture: true, signal },
  )

  /** Works out and advances a view's pointer light. `changed`: it must be drawn again; `moving`: it still changes. */
  function pointerLight(v: View, spec: GlassViewSpec, dt: number, still: boolean) {
    const l = v.light
    const u = v.u.light
    if (!LIGHT.on && l.glow.x === 0 && u[3] === 0) return { changed: false, moving: false }
    // (Only a held pointer that has not lit this glass yet can light it: no other frame measures it.)
    if (LIGHT.on && v.lensHx > 0 && beam.id !== -1 && !l.press) {
      const rect = v.canvas.getBoundingClientRect()
      const cx = rect.left + v.lensX * spec.unit
      const cy = rect.top + v.lensY * spec.unit
      const host = v.canvas.parentElement
      const over =
        Math.abs(beam.x - cx) <= v.lensHx * spec.unit &&
        Math.abs(beam.y - cy) <= v.lensHy * spec.unit &&
        !!host &&
        beam.over instanceof Node &&
        host.contains(beam.over) &&
        !host.matches(':disabled, [data-disabled], [aria-disabled="true"]')
      if (over) {
        l.press = true
        l.x = beam.x - cx
        l.y = beam.y - cy
      }
    }
    const held = l.press || l.key
    const target = LIGHT.on && held ? LIGHT.press : 0
    let moving = false
    if (still) {
      l.glow.x = target
      l.glow.v = 0
    } else {
      moving = stepSpring(l.glow, target, held ? { omega: (2 * Math.PI) / Math.max(LIGHT.rise, 0.01), zeta: Math.min(1, Math.max(0.05, 1 - LIGHT.riseBounce)) } : { omega: (2 * Math.PI) / Math.max(LIGHT.fade, 0.01), zeta: 1 }, dt)
    }
    const shine = Math.min(1, Math.max(0, l.glow.x))
    const strength = themeOf(v.canvas, options) === 'dark' ? LIGHT.strengthDark : LIGHT.strength
    const span = Math.min(Math.max(LIGHT.sizeMin, LIGHT.sizeMax), Math.max(LIGHT.sizeMin, LIGHT.size * 2 * Math.max(v.lensHx, v.lensHy) * spec.unit))
    const next = shine > 0 ? [l.x / spec.unit, l.y / spec.unit, span / spec.unit, shine * Math.min(1, Math.max(0, strength))] : [0, 0, 1, 0]
    const changed = next[0] !== u[0] || next[1] !== u[1] || next[2] !== u[2] || next[3] !== u[3]
    if (changed) for (let i = 0; i < 4; i++) u[i] = next[i]
    return { changed, moving }
  }

  /** Aims the cursor light. False when it lands where it already was: nothing to draw again. */
  function aimLight(v: View, spec: GlassViewSpec) {
    const rect = v.canvas.getBoundingClientRect()
    const dx = pointer.x - (rect.left + v.lensX * spec.unit)
    const dy = pointer.y - (rect.top + v.lensY * spec.unit)
    const d = Math.hypot(dx, dy)
    // The light turns in half-degree steps (one step is less than a level of rim light on an
    // 8-bit screen): a cursor moving far from a control leaves it as it is.
    const aim = d > 0.5 ? Math.round(Math.atan2(dy, dx) * (360 / Math.PI)) : v.aim
    const mix = spec.cursorLight ? pointer.mix : 0
    const same = mix === v.u.lightMix && (mix === 0 || aim === v.aim)
    if (aim !== v.aim) {
      v.aim = aim
      v.u.lightDir[0] = Math.cos((aim * Math.PI) / 360)
      v.u.lightDir[1] = Math.sin((aim * Math.PI) / 360)
    }
    v.u.lightMix = mix
    return !same
  }

  function present(v: View) {
    if (!alive || programState !== 'ready' || !v.bgTex || !v.fgTex) return
    // The shared GL canvas only grows, and each view is drawn into its top-left corner. Sizing
    // it to every view in turn gave it a new drawing buffer for each control on each frame: the
    // costliest call of a page with several controls.
    if (glW < v.devW || glH < v.devH) {
      glW = glCanvas.width = Math.min(maxTex, Math.max(glW, v.devW))
      glH = glCanvas.height = Math.min(maxTex, Math.max(glH, v.devH))
    }
    gl.viewport(0, glH - v.devH, v.devW, v.devH)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, v.bgTex)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, v.fgTex)
    const u = v.u
    block.set(u.size, at.uSize)
    block[at.uUnit] = u.unit
    block[at.uDevicePx] = u.devicePx
    block[at.uBlurShift] = u.blurShift
    block.set(u.center, at.uCenter)
    block.set(u.half, at.uHalf)
    block[at.uRadius] = u.radius
    block[at.uBevel] = u.bevel
    block[at.uRefract] = u.refract
    block[at.uMag] = u.mag
    block[at.uDisp] = u.disp
    block[at.uBlurC] = u.blurC
    block[at.uBlurE] = u.blurE
    block[at.uFrost] = u.frost
    block[at.uRim] = u.rim
    block[at.uCaustic] = u.caustic
    block[at.uInner] = u.inner
    block[at.uTopRefl] = u.topRefl
    block[at.uShOp] = u.shOp
    block[at.uShSoft] = u.shSoft
    block[at.uShOff] = u.shOff
    block.set(u.stretch, at.uStretch)
    block.set(u.shift, at.uShift)
    block.set(u.frostCenter, at.uFrostCenter)
    block.set(u.frostEdge, at.uFrostEdge)
    block.set(u.surface, at.uSurface)
    block[at.uLensOn] = u.lensOn
    block.set(u.lightDir, at.uLightDir)
    block[at.uLightMix] = u.lightMix
    block.set(u.light, at.uLight)
    block[at.uFgHide] = u.fgHide
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, block)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    v.ctx.clearRect(0, 0, v.devW, v.devH)
    v.ctx.drawImage(glCanvas, 0, 0, v.devW, v.devH, 0, 0, v.devW, v.devH)
  }

  function render(v: View, refresh: boolean) {
    const t0 = performance.now()
    const spec = v.spec()
    resizeLayers(v, spec)
    const theme = themeOf(v.canvas, options)
    const tokens = glassTokens[theme]

    const bg = v.bgCanvas.getContext('2d')!
    const fg = v.fgCanvas.getContext('2d')!
    for (const ctx of [bg, fg]) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, v.devW, v.devH)
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
    }
    const lens = spec.draw(bg, fg, tokens, theme)
    if (alive) {
      v.bgTex = upload(v.bgTex, 0, v.bgCanvas, true)
      v.fgTex = upload(v.fgTex, 1, v.fgCanvas, false)
    }

    const u = v.u
    u.size[0] = v.devW
    u.size[1] = v.devH
    u.unit = spec.unit * v.dpr
    u.devicePx = 1 / (spec.unit * v.dpr)
    u.blurShift = Math.log2(Math.max((spec.unit * v.dpr) / SHADER_DPR_REF, 1e-3))
    u.center[0] = lens.x
    u.center[1] = lens.y
    u.half[0] = Math.max(lens.hx, 0.5)
    u.half[1] = Math.max(lens.hy, 0.5)
    u.radius = Math.max(0, Math.min(lens.radius, Math.min(lens.hx, lens.hy) - 0.5))
    u.bevel = Math.max(lens.bevel, 1)
    u.refract = lens.refract
    u.mag = lens.mag
    u.disp = lens.disp
    u.blurC = lens.blurCenter
    u.blurE = lens.blurEdge
    u.frost = lens.frost
    u.rim = lens.rim
    u.caustic = lens.caustic
    u.inner = lens.inner
    u.topRefl = lens.topRefl
    u.shOp = lens.shadowOpacity
    u.shSoft = lens.shadowSoftness
    u.shOff = lens.shadowOffset
    u.stretch[0] = lens.stretchX
    u.stretch[1] = lens.stretchY
    u.shift[0] = lens.shiftX
    u.shift[1] = 0
    setVec3(u.frostCenter, lens.frostCenter ?? tokens.frostCenter)
    setVec3(u.frostEdge, lens.frostEdge ?? tokens.frostEdge)
    // What the glass sits on (a card, the page) comes from CSS so nested glass matches it.
    if (refresh || !v.surface) v.surface = getComputedStyle(v.canvas).getPropertyValue('--glass-surface').trim() || tokens.surface
    if (v.surface.startsWith('#')) {
      setVec3(u.surface, v.surface)
    } else if (options.resolveColor) {
      const [r, g, b] = options.resolveColor(v.surface)
      u.surface[0] = r
      u.surface[1] = g
      u.surface[2] = b
    } else {
      const rgb = parseRgbString(v.surface)
      if (rgb) {
        u.surface[0] = rgb[0]
        u.surface[1] = rgb[1]
        u.surface[2] = rgb[2]
      } else {
        setVec3(u.surface, tokens.surface)
      }
    }
    u.lensOn = lens.visible === false ? 0 : 1
    u.fgHide = spec.fgUnderLens ?? 0
    v.lensX = lens.x
    v.lensY = lens.y
    v.lensHx = lens.visible === false ? 0 : lens.hx * lens.stretchX
    v.lensHy = lens.visible === false ? 0 : lens.hy * lens.stretchY
    aimLight(v, spec)
    present(v)
    v.renders++
    v.renderMs += performance.now() - t0
  }

  let last = 0
  function tick(now: number) {
    raf = 0
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60
    last = now
    if (alive && programState === 'compiling') {
      const done = Boolean(program && parallelCompile && gl.getProgramParameter(program, parallelCompile.COMPLETION_STATUS_KHR))
      if (done) {
        if (!finalizeProgram()) {
          dispose()
          return
        }
        for (const v of views) v.dirty = true
      } else {
        if (performance.now() >= compileDeadline) {
          dispose()
          return
        }
        for (const v of views) {
          v.spec().step?.(dt, reducedMotion.matches)
        }
        if (!disposed) raf = requestAnimationFrame(tick)
        return
      }
    }
    if (!alive || programState !== 'ready') return
    const mixTarget = pointer.active ? 1 : 0
    const mixBefore = pointer.mix
    pointer.mix = reducedMotion.matches ? mixTarget : pointer.mix + (mixTarget - pointer.mix) * Math.min(1, dt * 6)
    if (Math.abs(pointer.mix - mixTarget) < 0.002) pointer.mix = mixTarget
    const relight = pointer.moved || pointer.mix !== mixBefore
    pointer.moved = false
    let running = pointer.mix !== mixTarget
    for (const v of views) {
      const spec = v.spec()
      const moving = spec.step?.(dt, reducedMotion.matches) ?? false
      if (moving) running = true
      if (!v.visible) continue
      const lit = pointerLight(v, spec, dt, reducedMotion.matches)
      if (lit.moving) running = true
      if (moving || v.dirty || spec.alwaysRender) {
        const refresh = v.dirty
        v.dirty = false
        render(v, refresh)
        // A naive view asks for another frame always.
        if (spec.alwaysRender) running = true
      } else if (relight && v.devW > 0) {
        // Only the light moved: re-shade with the existing layers, no redraw or upload.
        const spec = v.spec()
        if ((spec.cursorLight && aimLight(v, spec)) || lit.changed) present(v)
      } else if (lit.changed && v.devW > 0) {
        present(v)
      }
    }
    if (running) raf = requestAnimationFrame(tick)
    else last = 0
  }
  wake()

  const createViewSync = (canvas: HTMLCanvasElement, spec: () => GlassViewSpec): GlassViewHandle => {
    if (disposed) throw new Error('GlassRuntime is disposed')
    const view: View = {
      canvas,
      ctx: canvas.getContext('2d', { willReadFrequently: false })!,
      spec,
      bgCanvas: makeLayer(),
      fgCanvas: makeLayer(),
      bgTex: null,
      fgTex: null,
      u: createUniforms(),
      devW: 0,
      devH: 0,
      dpr: 0,
      dirty: true,
      visible: true,
      surface: '',
      lensX: 0,
      lensY: 0,
      aim: 9999,
      lensHx: 0,
      lensHy: 0,
      light: { glow: { x: 0, v: 0 }, x: 0, y: 0, press: false, key: false },
      renders: 0,
      renderMs: 0,
    }
    views.add(view)
    io?.observe(canvas)
    resizeLayers(view, spec())
    wake()
    return {
      invalidate: () => {
        if (disposed) return
        view.dirty = true
        wake()
      },
      stats: () => ({ renders: view.renders, ms: view.renderMs }),
      dispose: () => {
        if (!views.delete(view)) return
        io?.unobserve(canvas)
        if (!gl.isContextLost()) {
          if (view.bgTex) gl.deleteTexture(view.bgTex)
          if (view.fgTex) gl.deleteTexture(view.fgTex)
        }
        view.bgTex = view.fgTex = null
        view.bgCanvas.width = view.bgCanvas.height = 0
        view.fgCanvas.width = view.fgCanvas.height = 0
      },
    }
  }

  const dispose = () => {
    if (disposed) return
    disposed = true
    alive = false
    programState = 'idle'
    ac.abort()
    themeObserver?.disconnect()
    io?.disconnect()
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
    for (const v of [...views]) {
      views.delete(v)
      if (!gl.isContextLost()) {
        if (v.bgTex) gl.deleteTexture(v.bgTex)
        if (v.fgTex) gl.deleteTexture(v.fgTex)
      }
      v.bgTex = v.fgTex = null
      v.bgCanvas.width = v.bgCanvas.height = 0
      v.fgCanvas.width = v.fgCanvas.height = 0
    }
    clearGlObjects()
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    glCanvas.width = 0
    glCanvas.height = 0
    glW = 0
    glH = 0
    resetDrawCache()
    if (activeRuntime === api) activeRuntime = null
  }

  const api: GlassRuntime = {
    createViewSync,
    async createView(canvas: HTMLCanvasElement, spec: () => GlassViewSpec): Promise<GlassViewHandle> {
      return createViewSync(canvas, spec)
    },
    dispose,
    isAlive: () => alive && !disposed,
    isDisposed: () => disposed,
    getAbortSignal: () => signal,
    getCanvas: () => glCanvas,
  }
  return api
}

let activeRuntime: GlassRuntime | null = null

/** Creates a scoped optical control runtime (`null` when WebGL2 is unavailable). */
export function createScopedGlassRuntime(options: ScopedGlassRuntimeOptions = {}): GlassRuntime | null {
  return createRuntime(options)
}

/** Disposes the module-level shared optical control runtime if any. */
export function disposeRuntime() {
  activeRuntime?.dispose()
  activeRuntime = null
}

/** Lazily creates the shared renderer (client only). Never caches a failed initialization. */
export async function getGlassRuntime(): Promise<GlassRuntime | null> {
  if (!activeRuntime || activeRuntime.isDisposed()) {
    activeRuntime = createRuntime()
  }
  return activeRuntime
}

export function getControlShaderSources(): { vertex: string; fragment: string } {
  return { vertex: VERTEX, fragment: FRAGMENT }
}
