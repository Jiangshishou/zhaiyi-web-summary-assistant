import type { CompletionImageInput, CompletionRequest } from "./summarizer";
import type { ModelInfo, ProviderConfig, WebProviderStatus } from "../shared/types";
import { DEEPSEEK_WEB_MODELS } from "../shared/deepseekWeb";
import { isRecord, readArray, readRecord } from "../shared/jsonRead";
import { readSettings, writeSettings } from "../shared/storage";
import * as deepseekPow from "../shared/deepseekPow";
import { randomUuid } from "../shared/uuid";

const APP_URL = "https://chat.deepseek.com/";
const API_BASE = "https://chat.deepseek.com/api/v0";
const BASE_HEADERS: Record<string, string> = { "content-type": "application/json", origin: "https://chat.deepseek.com", referer: APP_URL, "x-client-version": "2.0.2", "x-client-platform": "web" };
const TOKEN_TTL_MS = 60 * 60 * 1000;
const STORAGE_KEY = "deepseekWebTokenCache";
const ERROR_DETAIL_LIMIT = 300;

interface DeepSeekTokens { token: string; }
interface TokenCacheEntry { tokens: DeepSeekTokens; sessionId: string; fetchedAt: number; }
interface DeepSeekFragment { id?: number; type: string; content: string; }
interface StreamState { fragments: DeepSeekFragment[]; extraText: string; extraThink: string; recentFrames: string[]; pendingDelta: string; needsFullReconcile: boolean; }
type ProbeResult = { ok: true; status: Extract<WebProviderStatus, "available">; checkedAt: number; tokens: DeepSeekTokens; models?: ModelInfo[] } | { ok: false; status: Extract<WebProviderStatus, "unavailable">; checkedAt: number; error: string };
type ProbeSaved = { ok: true; status: "available"; checkedAt: number; models?: ModelInfo[] } | { ok: false; status: "unavailable"; checkedAt: number; error: string };

class DeepSeekThinkingOnlyError extends Error {
  constructor(message: string, readonly frames: string[]) { super(message); this.name = "DeepSeekThinkingOnlyError"; }
}

let tokenCache: TokenCacheEntry | undefined;
const storageLocal = () => (typeof chrome !== "undefined" ? chrome.storage?.local : undefined);
const UPLOAD_TARGET_PATH = "/api/v0/file/upload_file";
const COMPLETION_TARGET_PATH = "/api/v0/chat/completion";
const FILE_POLL_INTERVAL_MS = 900;
const FILE_POLL_MAX_WAIT_MS = 20_000;
const MAX_DEEPSEEK_UPLOAD_IMAGES = 5;

let filePollIntervalMs = FILE_POLL_INTERVAL_MS;
let filePollMaxWaitMs = FILE_POLL_MAX_WAIT_MS;

export function setDeepSeekFilePollTimingForTests(intervalMs: number, maxWaitMs: number): void {
  filePollIntervalMs = intervalMs;
  filePollMaxWaitMs = maxWaitMs;
}

const dsFetch = (
  path: string,
  token: string,
  init: { method?: string; body?: BodyInit; extraHeaders?: Record<string, string>; omitJsonContentType?: boolean } = {}
) => {
  const headers: Record<string, string> = { ...BASE_HEADERS, authorization: `Bearer ${token}`, ...init.extraHeaders };
  if (init.omitJsonContentType) delete headers["content-type"];
  return fetch(`${API_BASE}${path}`, {
    method: init.method ?? "POST",
    credentials: "include",
    headers,
    ...(init.body !== undefined ? { body: init.body } : {})
  });
};

async function loadTokenCache(now: () => number = Date.now): Promise<TokenCacheEntry | undefined> {
  const entry = (await storageLocal()?.get(STORAGE_KEY))?.[STORAGE_KEY] as TokenCacheEntry | undefined;
  if (entry?.tokens?.token && now() - entry.fetchedAt < TOKEN_TTL_MS) { tokenCache = entry; return entry; }
  return undefined;
}
const saveTokenCache = async (entry: TokenCacheEntry) => { await storageLocal()?.set({ [STORAGE_KEY]: entry }); };
const clearTokenStorage = async () => { await storageLocal()?.remove(STORAGE_KEY); };

export const listDeepSeekWebModels = async (): Promise<ModelInfo[]> => DEEPSEEK_WEB_MODELS;
export async function clearDeepSeekWebTokenCacheForTests(): Promise<void> { tokenCache = undefined; await clearTokenStorage(); }
export function clearDeepSeekWebTokenMemoryCacheForTests(): void { tokenCache = undefined; }

export async function completeDeepSeekWeb(config: ProviderConfig, request: CompletionRequest, onChunk?: (chunk: string) => void): Promise<string> {
  const model = config.selectedModel.trim();
  if (!model) throw new Error("DeepSeek 网页端还没有选择模型，请先在设置里选择");
  try { if (typeof deepseekPow.preloadDeepSeekPowWasm === "function") void deepseekPow.preloadDeepSeekPowWasm(); } catch { /* noop */ }
  const thinkingEnabled = request.thinking?.thinking?.type === "enabled";
  const modelType = model === "deepseek-chat" ? "default" : model.replace(/^deepseek-/, "");

  let tokens: DeepSeekTokens;
  if (tokenCache && Date.now() - tokenCache.fetchedAt < TOKEN_TTL_MS) {
    tokens = tokenCache.tokens;
  } else {
    const stored = await loadTokenCache();
    if (stored) tokens = stored.tokens;
    else {
      const probe = await probeDeepSeekWeb(Date.now, { includeModels: false });
      if (!probe.ok) throw new Error("DeepSeek 网页端暂时不可用，请稍后重试");
      tokens = probe.tokens;
      tokenCache = { tokens, sessionId: "", fetchedAt: probe.checkedAt };
      void saveTokenCache(tokenCache).catch((e) => console.warn("[YouMind] deepseek-web: failed to persist token cache", e instanceof Error ? e.message : String(e)));
    }
  }
  const prompt = `${request.system}\n\n${request.user}`, searchEnabled = Boolean(request.webSearch);
  let refFileIds: string[] = [];
  if (request.images?.length) {
    refFileIds = await uploadDeepSeekWebImages(tokens.token, request.images);
  }
  let emitted = false;
  const track = onChunk ? (c: string) => { emitted = true; onChunk(c); } : undefined;
  try { return await runCompletion(tokens, modelType, prompt, thinkingEnabled, searchEnabled, refFileIds, track); }
  catch (error) {
    if (!thinkingEnabled || emitted || !(error instanceof DeepSeekThinkingOnlyError)) throw error;
    console.warn("[YouMind] deepseek-web: 只收到思考内容，关闭思考重试一次", { frames: error.frames });
    return runCompletion(tokens, modelType, prompt, false, searchEnabled, refFileIds, onChunk);
  }
}

async function runCompletion(
  tokens: DeepSeekTokens,
  modelType: string,
  prompt: string,
  thinkingEnabled: boolean,
  searchEnabled: boolean,
  refFileIds: string[],
  onChunk?: (chunk: string) => void
): Promise<string> {
  let prewarmed = "";
  if (tokenCache?.sessionId && tokenCache.tokens.token === tokens.token) { prewarmed = tokenCache.sessionId; tokenCache.sessionId = ""; }
  const [sessionId, pow] = await Promise.all([prewarmed ? Promise.resolve(prewarmed) : createSession(tokens.token), fetchPow(tokens.token, prewarmed || undefined, COMPLETION_TARGET_PATH)]);
  if (!pow) throw new Error("DeepSeek 登录校验失败，请刷新 DeepSeek 页面后重试");
  const res = await dsFetch("/chat/completion", tokens.token, {
    extraHeaders: { referer: `https://chat.deepseek.com/a/chat/s/${sessionId}`, "x-ds-pow-response": pow },
    body: JSON.stringify({ chat_session_id: sessionId, parent_message_id: null, prompt, ref_file_ids: refFileIds, thinking_enabled: thinkingEnabled, model_type: modelType, search_enabled: searchEnabled })
  });
  if (res.status === 401) { tokenCache = undefined; await clearTokenStorage(); throw new Error("DeepSeek 登录已过期，请重新登录后再试"); }
  if (!res.ok) throw new Error(`DeepSeek 拒绝了这次请求（${res.status}）`);
  return readResponse(res, onChunk);
}

/**
 * Uploads content screenshots to DeepSeek Web's native file OCR service
 * (`POST /api/v0/file/upload_file` + `GET /api/v0/file/fetch_files`), returning ready `ref_file_ids`.
 * Individual failures warn and degrade gracefully so text summarization is never blocked.
 */
export async function uploadDeepSeekWebImages(token: string, images: CompletionImageInput[]): Promise<string[]> {
  const uploadedIds: string[] = [];
  for (const img of images.slice(0, MAX_DEEPSEEK_UPLOAD_IMAGES)) {
    try {
      const pow = await fetchPow(token, undefined, UPLOAD_TARGET_PATH);
      if (!pow) {
        console.warn("[YouMind] deepseek-web: image upload skipped (PoW unavailable)", { id: img.id });
        continue;
      }
      const form = new FormData();
      const buf = img.bytes.buffer.slice(img.bytes.byteOffset, img.bytes.byteOffset + img.bytes.byteLength) as ArrayBuffer;
      form.append("file", new Blob([buf], { type: img.mimeType }), img.fileName);
      const res = await dsFetch("/file/upload_file", token, {
        body: form,
        omitJsonContentType: true,
        extraHeaders: {
          "x-ds-pow-response": pow,
          "x-file-size": String(img.bytes.byteLength)
        }
      });
      if (res.status === 401) {
        tokenCache = undefined;
        await clearTokenStorage();
        throw new Error("DeepSeek 登录已过期，请重新登录后再试");
      }
      if (!res.ok) {
        console.warn("[YouMind] deepseek-web: image upload rejected", { id: img.id, status: res.status });
        continue;
      }
      const json = await res.json();
      const biz = readRecord(readRecord(readRecord(json)?.data)?.biz_data);
      const root = readRecord(json);
      const dataRec = readRecord(root?.data);
      const fileId = [biz?.id, biz?.file_id, dataRec?.id, dataRec?.file_id, root?.id, root?.file_id]
        .find((v): v is string => typeof v === "string" && v.length > 0);
      if (!fileId) {
        console.warn("[YouMind] deepseek-web: upload response missing file id", { id: img.id });
        continue;
      }
      const initialStatus = String(biz?.status ?? dataRec?.status ?? "").toUpperCase();
      if (initialStatus === "FAILED" || initialStatus === "ERROR") {
        console.warn("[YouMind] deepseek-web: uploaded image immediately failed", { id: img.id, fileId });
        continue;
      }
      uploadedIds.push(fileId);
    } catch (error) {
      if (error instanceof Error && error.message.includes("登录已过期")) throw error;
      console.warn("[YouMind] deepseek-web: image upload error", {
        id: img.id,
        reason: error instanceof Error ? error.message : String(error)
      });
    }
  }
  if (!uploadedIds.length) return [];
  return waitForDeepSeekFilesReady(token, uploadedIds);
}

async function waitForDeepSeekFilesReady(token: string, fileIds: string[]): Promise<string[]> {
  const ready = new Set<string>();
  const failed = new Set<string>();
  const deadline = Date.now() + filePollMaxWaitMs;

  while (Date.now() <= deadline && ready.size + failed.size < fileIds.length) {
    const pending = fileIds.filter((id) => !ready.has(id) && !failed.has(id));
    if (!pending.length) break;
    try {
      const query = new URLSearchParams({ file_ids: pending.join(",") });
      const res = await dsFetch(`/file/fetch_files?${query.toString()}`, token, { method: "GET", omitJsonContentType: true });
      if (res.status === 401) {
        tokenCache = undefined;
        await clearTokenStorage();
        throw new Error("DeepSeek 登录已过期，请重新登录后再试");
      }
      if (!res.ok) {
        console.warn("[YouMind] deepseek-web: fetch_files non-2xx", { status: res.status });
        break;
      }
      const json = await res.json();
      const biz = readRecord(readRecord(readRecord(json)?.data)?.biz_data);
      const files = readArray(biz?.files ?? readRecord(readRecord(json)?.data)?.files);
      for (const raw of files) {
        const f = readRecord(raw);
        const id = typeof f?.id === "string" ? f.id : typeof f?.file_id === "string" ? f.file_id : "";
        if (!id) continue;
        const st = String(f?.status ?? "").toUpperCase();
        if (st === "SUCCESS" || st === "DONE" || st === "PARSED") ready.add(id);
        else if (st === "FAILED" || st === "ERROR") {
          failed.add(id);
          console.warn("[YouMind] deepseek-web: image OCR failed on server", { fileId: id, errorCode: f?.error_code });
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("登录已过期")) throw error;
      console.warn("[YouMind] deepseek-web: fetch_files error", error instanceof Error ? error.message : String(error));
      break;
    }
    if (ready.size + failed.size >= fileIds.length || Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, filePollIntervalMs));
  }

  const orderedReady = fileIds.filter((id) => ready.has(id));
  if (orderedReady.length < fileIds.length) {
    console.warn("[YouMind] deepseek-web: partial image OCR ready", {
      requested: fileIds.length,
      ready: orderedReady.length,
      failed: failed.size
    });
  }
  return orderedReady;
}

export async function probeDeepSeekWeb(now: () => number = Date.now, options: { includeModels?: boolean } = {}): Promise<ProbeResult> {
  const checkedAt = now(), includeModels = options.includeModels !== false;
  try {
    const stored = await loadTokenCache(now);
    if (stored?.tokens?.token) {
      const models = includeModels ? await fetchModels(stored.tokens.token).catch(() => undefined) : undefined;
      return { ok: true, status: "available", checkedAt, tokens: stored.tokens, models };
    }
    const token = await readTokenFromTab();
    if (!token) throw new Error("DeepSeek 登录状态无效，请重新登录");
    const models = includeModels ? await fetchModels(token).catch(() => undefined) : undefined;
    const tokens = { token };
    await saveTokenCache({ tokens, sessionId: "", fetchedAt: checkedAt });
    return { ok: true, status: "available", checkedAt, tokens, models };
  } catch (e) { return { ok: false, status: "unavailable", checkedAt, error: e instanceof Error ? e.message : String(e) }; }
}

export async function probeAndSaveDeepSeekWeb(now: () => number = Date.now): Promise<ProbeSaved> {
  const result = await probeDeepSeekWeb(now);
  await writeSettings({ ...(await readSettings()), deepseekWebStatus: result.status, deepseekWebLastCheckedAt: result.checkedAt, ...(result.ok && result.models?.length ? { deepseekWebModels: result.models } : {}) });
  if (!result.ok) return result;
  tokenCache = { tokens: result.tokens, sessionId: await createSession(result.tokens.token).catch(() => ""), fetchedAt: result.checkedAt };
  await saveTokenCache(tokenCache);
  return { ok: true, status: result.status, checkedAt: result.checkedAt, models: result.models };
}

async function readTokenFromTab(): Promise<string | undefined> {
  if (typeof chrome === "undefined" || !chrome.scripting) return undefined;
  const tabs = await chrome.tabs.query({ url: "https://chat.deepseek.com/*" });
  let tabId = tabs[0]?.id;
  if (!tabId) {
    tabId = (await chrome.tabs.create({ url: APP_URL, active: false })).id;
    if (!tabId) return undefined;
    await new Promise<void>((resolve) => {
      const finish = () => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(onUpd); resolve(); };
      const t = setTimeout(finish, 10_000);
      const onUpd = (id: number, info: { status?: string }) => { if (id === tabId && info.status === "complete") finish(); };
      chrome.tabs.onUpdated.addListener(onUpd);
    });
  }
  try {
    const token = (await chrome.scripting.executeScript({
      target: { tabId },
      func: () => { try { const r = localStorage.getItem("userToken"); return r ? (JSON.parse(r)?.value ?? null) : null; } catch { return null; } }
    }))?.[0]?.result;
    return typeof token === "string" && token ? token : undefined;
  } finally { if (!tabs[0]?.id && tabId) chrome.tabs.remove(tabId).catch(() => undefined); }
}

async function createSession(token: string): Promise<string> {
  const res = await dsFetch("/chat_session/create", token, { body: "{}" });
  if (!res.ok) throw new Error(`DeepSeek 没有建立会话（${res.status}），请重试`);
  const biz = readRecord(readRecord(readRecord(await res.json())?.data)?.biz_data);
  const id = readRecord(biz?.chat_session)?.id ?? biz?.id;
  if (typeof id === "string" && id) return id;
  throw new Error("DeepSeek 没有返回会话，请重试");
}

async function fetchPow(token: string, sessionId?: string, targetPath = COMPLETION_TARGET_PATH): Promise<string | undefined> {
  const res = await dsFetch("/chat/create_pow_challenge", token, { extraHeaders: { referer: sessionId ? `https://chat.deepseek.com/a/chat/s/${sessionId}` : APP_URL }, body: JSON.stringify({ target_path: targetPath }) });
  if (!res.ok) { console.error("[YouMind] deepseek-web: PoW challenge request failed:", res.status, targetPath); return undefined; }
  const json = await res.json();
  const ch = readRecord(readRecord(readRecord(readRecord(json)?.data)?.biz_data)?.challenge);
  if (!ch) { console.error("[YouMind] deepseek-web: no challenge in response:", JSON.stringify(json).slice(0, 500)); return undefined; }
  return deepseekPow.solveDeepSeekPow({
    algorithm: String(ch.algorithm ?? ""), challenge: String(ch.challenge ?? ""), salt: String(ch.salt ?? ""),
    difficulty: Number(ch.difficulty ?? 1), expire_at: Number(ch.expire_at ?? 0),
    signature: String(ch.signature ?? ""), target_path: String(ch.target_path ?? targetPath)
  });
}

async function fetchModels(token: string): Promise<ModelInfo[] | undefined> {
  const res = await dsFetch(`/client/settings?${new URLSearchParams({ did: randomUuid(), scope: "model" })}`, token, { method: "GET" });
  if (!res.ok) return undefined;
  const cfgs = readArray(readRecord(readRecord(readRecord(readRecord(readRecord(await res.json())?.data)?.biz_data)?.settings)?.model_configs)?.value);
  const models: ModelInfo[] = [];
  for (const raw of cfgs) {
    const mc = readRecord(raw), mt = typeof mc?.model_type === "string" ? mc.model_type : "";
    if (!mt || mc?.enabled === false || mt === "vision") continue;
    models.push({ id: mt === "default" ? "deepseek-chat" : `deepseek-${mt}`, label: mt === "default" ? "DeepSeek" : `DeepSeek ${mt}` });
  }
  return models.length ? models : undefined;
}

const createState = (): StreamState => ({ fragments: [], extraText: "", extraThink: "", recentFrames: [], pendingDelta: "", needsFullReconcile: false });
const lastSeg = (p: string): string => p.slice(p.lastIndexOf("/") + 1);
const isThink = (t: string | null | undefined): boolean => String(t ?? "").toUpperCase() === "THINK";
const isRespPath = (p: string): boolean => (p === "response" || p.startsWith("response/")) && /^(?:content|text|markdown|delta)$/.test(lastSeg(p));
const fragText = (s: StreamState, think: boolean): string => s.fragments.filter((f) => isThink(f.type) === think).map((f) => f.content).join("");
const responseText = (s: StreamState): string => fragText(s, false) + s.extraText;

function mergeFragments(state: StreamState, list: unknown[], append: boolean): void {
  const incoming: DeepSeekFragment[] = list.map((raw) => {
    const r = readRecord(raw), id = typeof r?.id === "number" ? r.id : undefined;
    return { ...(id !== undefined ? { id } : {}), type: typeof r?.type === "string" ? r.type : "RESPONSE", content: typeof r?.content === "string" ? r.content : typeof r?.text === "string" ? r.text : "" };
  });
  if (!append) { state.fragments = incoming; state.extraText = ""; state.extraThink = ""; state.pendingDelta = ""; state.needsFullReconcile = true; return; }
  for (const frag of incoming) {
    const idx = frag.id === undefined ? -1 : state.fragments.findIndex((c) => c.id === frag.id);
    if (idx < 0) {
      state.fragments.push({ ...frag });
      if (!isThink(frag.type) && frag.content) { if (!state.extraText && !state.needsFullReconcile) state.pendingDelta += frag.content; else state.needsFullReconcile = true; }
    } else {
      const existing = state.fragments[idx];
      if (existing) { existing.type = frag.type; if (frag.content) existing.content = frag.content; state.needsFullReconcile = true; }
    }
  }
}

function consumeFrame(frame: unknown, state: StreamState): void {
  const r = readRecord(frame);
  if (!r) return;
  if (r.o === "BATCH" && Array.isArray(r.v)) { for (const c of r.v) consumeFrame(c, state); return; }
  const path = typeof r.p === "string" ? r.p : "", val = r.v, seg = lastSeg(path);
  if (seg === "fragments" && Array.isArray(val)) { mergeFragments(state, val, r.o === "APPEND"); return; }
  if (!path && isRecord(val)) { const frags = readArray(readRecord(readRecord(val)?.response)?.fragments); if (frags.length) mergeFragments(state, frags, false); return; }
  if (seg === "thinking_content" || seg === "reasoning_content") { if (typeof val === "string") state.extraThink += val; return; }
  if (typeof val !== "string") return;
  const appendExtra = () => { state.extraText += val; if (val && !state.needsFullReconcile) state.pendingDelta += val; };
  const patch = /^response\/fragments\/(-?\d+)\//.exec(path);
  if (patch?.[1] !== undefined && isRespPath(path)) {
    const rawIdx = Number(patch[1]), idx = rawIdx < 0 ? state.fragments.length - 1 : rawIdx, f = state.fragments[idx];
    if (!f) { appendExtra(); return; }
    f.content += val;
    if (!isThink(f.type) && val) {
      if (!state.extraText && !state.needsFullReconcile && !state.fragments.slice(idx + 1).some((x) => !isThink(x.type))) state.pendingDelta += val;
      else state.needsFullReconcile = true;
    }
    return;
  }
  if (isRespPath(path)) { appendExtra(); return; }
  if (!path) {
    const last = state.fragments[state.fragments.length - 1];
    if (!last) { appendExtra(); return; }
    last.content += val;
    if (!isThink(last.type) && val) { if (!state.extraText && !state.needsFullReconcile) state.pendingDelta += val; else state.needsFullReconcile = true; }
  }
}

function feedLine(line: string, state: StreamState): void {
  const compact = line.replace(/\s+/g, " ").trim().slice(0, 200);
  if (compact) { state.recentFrames.push(compact); if (state.recentFrames.length > 8) state.recentFrames.shift(); }
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("event:") || trimmed.startsWith(":")) return;
  const data = trimmed.startsWith("data: ") ? trimmed.slice(6) : trimmed;
  if (!data || data === ":") return;
  let parsed: unknown;
  try { parsed = JSON.parse(data); } catch { if (trimmed.startsWith("{")) console.error("[YouMind] deepseek-web: SSE skipped line:", trimmed.slice(0, 200)); return; }
  const r = readRecord(parsed);
  if (r?.type === "error") {
    const detail = typeof r.v === "string" ? r.v : typeof r.msg === "string" ? r.msg : typeof r.message === "string" ? r.message : JSON.stringify(r);
    throw new Error(`生成中断，请重试（${detail.slice(0, ERROR_DETAIL_LIMIT)}）`);
  }
  consumeFrame(parsed, state);
}

function requireResponseText(state: StreamState): string {
  const text = responseText(state);
  if (text.trim()) return text;
  if ((fragText(state, true) + state.extraThink).trim()) throw new DeepSeekThinkingOnlyError("DeepSeek 这次只返回了思考内容，没有正文，请重试", state.recentFrames);
  throw new Error("DeepSeek 这次没有返回正文，请重试");
}

async function readResponse(response: Response, onChunk?: (chunk: string) => void): Promise<string> {
  const ct = response.headers.get("content-type") ?? "";
  if (!ct.includes("text/event-stream") && !ct.includes("text/plain")) {
    const body = await response.text();
    let msg = `DeepSeek 返回的数据格式无法识别（${ct || "无 content-type"}）`;
    try {
      const obj = JSON.parse(body) as Record<string, unknown>;
      if (typeof obj.code === "number" && obj.code >= 40000) {
        const detail = typeof obj.msg === "string" ? obj.msg.slice(0, ERROR_DETAIL_LIMIT) : "";
        msg = detail ? `DeepSeek 返回错误（${obj.code}）：${detail}` : `DeepSeek 返回错误（${obj.code}）`;
      }
    } catch { /* redact raw non-JSON body */ }
    console.warn(`[YouMind] deepseekWeb: unreadable response content-type=${ct || "none"} bytes=${body.length}`);
    throw new Error(msg);
  }
  const state = createState();
  if (!response.body || !onChunk) {
    for (const line of (await response.text()).split(/\r?\n/)) feedLine(line, state);
    return requireResponseText(state);
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = "", emittedPieces: string[] = [];
  const flush = (): void => {
    if (!state.needsFullReconcile) {
      if (!state.pendingDelta) return;
      const d = state.pendingDelta; state.pendingDelta = ""; emittedPieces.push(d); onChunk(d); return;
    }
    state.needsFullReconcile = false; state.pendingDelta = "";
    const emitted = emittedPieces.length <= 1 ? (emittedPieces[0] ?? "") : emittedPieces.join("");
    const current = responseText(state);
    if (current === emitted) { emittedPieces = emitted ? [emitted] : []; return; }
    if (current.startsWith(emitted)) { const d = current.slice(emitted.length); if (d) onChunk(d); }
    emittedPieces = current ? [current] : [];
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/); buffer = lines.pop() ?? "";
      for (const line of lines) feedLine(line, state);
      flush();
    }
    buffer += decoder.decode();
    if (buffer.trim()) feedLine(buffer, state);
    flush();
    return requireResponseText(state);
  } finally { reader.releaseLock(); }
}
