export interface DeepSeekPowChallenge {
  algorithm: string; challenge: string; salt: string; difficulty: number; expire_at: number; signature: string; target_path: string;
}
interface PowRt {
  memory: WebAssembly.Memory; malloc: (s: number, a: number) => number; addToStack: (d: number) => number;
  solve: (r: number, cp: number, cl: number, pp: number, pl: number, diff: number) => void;
  buf: ArrayBuffer; u8: Uint8Array; i32: Int32Array; f64: Float64Array;
}

const enc = new TextEncoder();
let rt: PowRt | undefined, loading: Promise<PowRt> | undefined;
const syncViews = (r: PowRt): void => {
  if (r.buf !== r.memory.buffer) { r.buf = r.memory.buffer; r.u8 = new Uint8Array(r.buf); r.i32 = new Int32Array(r.buf); r.f64 = new Float64Array(r.buf); }
};

async function loadWasm(): Promise<PowRt> {
  if (rt) return rt;
  return (loading ??= (async () => {
    const res = await fetch(chrome.runtime.getURL("assets/sha3_wasm_bg.wasm"));
    const canStream = typeof WebAssembly.instantiateStreaming === "function" && typeof Response === "function" && res instanceof Response && (res.headers?.get("content-type") ?? "").includes("wasm");
    const inst = canStream ? (await WebAssembly.instantiateStreaming(res, {})).instance : await WebAssembly.instantiate(await WebAssembly.compile(await res.arrayBuffer()), {});
    const ex = inst.exports, memory = ex.memory as WebAssembly.Memory, buf = memory.buffer;
    return (rt = { memory, malloc: ex.__wbindgen_export_0 as PowRt["malloc"], addToStack: ex.__wbindgen_add_to_stack_pointer as PowRt["addToStack"], solve: ex.wasm_solve as PowRt["solve"], buf, u8: new Uint8Array(buf), i32: new Int32Array(buf), f64: new Float64Array(buf) });
  })().catch((e) => { loading = undefined; throw e; }));
}

export const preloadDeepSeekPowWasm = (): Promise<void> =>
  rt || typeof chrome === "undefined" || typeof chrome.runtime?.getURL !== "function" ? Promise.resolve() : loadWasm().then(() => undefined, () => undefined);

function toBase64Utf8(json: string): string {
  for (let i = 0; i < json.length; i += 1) {
    if (json.charCodeAt(i) > 0xff) {
      const b = enc.encode(json); let bin = "";
      for (let j = 0; j < b.length; j += 0x8000) bin += String.fromCharCode(...b.subarray(j, j + 0x8000));
      return btoa(bin);
    }
  }
  return btoa(json);
}

export async function solveDeepSeekPow(c: DeepSeekPowChallenge): Promise<string> {
  const r = await loadWasm(), ret = r.addToStack(-16);
  const put = (s: string) => { const b = enc.encode(s), p = r.malloc(b.length, 1); syncViews(r); r.u8.set(b, p); return [p, b.length] as const; };
  try {
    const [cp, cl] = put(c.challenge), [pp, pl] = put(`${c.salt}_${c.expire_at}_`);
    r.solve(ret, cp, cl, pp, pl, c.difficulty); syncViews(r);
    if (r.i32[ret >> 2] === 0) throw new Error("PoW WASM 求解失败：未找到答案");
    return toBase64Utf8(JSON.stringify({ algorithm: c.algorithm, challenge: c.challenge, salt: c.salt, answer: Math.floor(r.f64[(ret + 8) >> 3]), signature: c.signature, target_path: c.target_path }));
  } finally { r.addToStack(16); }
}
