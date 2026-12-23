import { defaultProviders, defaultSettings } from "./defaults";
import {
  createDeepSeekWebProviderSettings,
  DEEPSEEK_WEB_PROVIDER_ID,
  isLegacyOrForbiddenProviderId,
  migrateLegacyDefaultProvider,
  readModelThinkingLevels
} from "./providerPolicy";
import type { ModelInfo, OutputCompressionMode, PageCache, PanelState, ProviderConfig, ProviderSettings, Settings, SourcePayload, SubtitleTranslationTarget, ThemeMode } from "./types";

const SETTINGS_KEY = "ym:settings", PROVIDERS_KEY = "ym:providers", PAGE_CACHE_PREFIX = "ym:pageCache:", PAGE_CACHE_INDEX_KEY = "ym:pageCacheIndex";
const LEGACY_SETTINGS = ["chatIncludePageContentDefault", "maxDirectChars", "chunkTargetChars", "summaryTuningVersion", "showSourceStatus", "outputCompressionMode", "imaWebStatus", "imaWebLastCheckedAt", "imaWebModels", "geminiWebStatus", "geminiWebLastCheckedAt", "geminiWebThinkingLevel", "geminiWebModels", "geminiWebModelModes", "visualTheme", "liquidGlassReadability"] as const;
const TRACKING_KEYS = new Set(["fbclid", "gclid", "gbraid", "wbraid", "mc_cid", "mc_eid", "igshid", "spm", "from", "share_source", "shareid", "si"]);

type LegacySettings = Partial<Settings> & Record<string, unknown> & { outputCompressionMode?: OutputCompressionMode };
type StoredPageCache = PageCache & { _sourceCompact?: { md?: "text"; st?: "text" | "md" } };
type PageCacheIndex = Record<string, number>;
interface RuntimeState { index?: PageCacheIndex; pendingEvictions: Set<string>; keyEpochs: Map<string, number>; clearAllEpoch: number; }

const states = new WeakMap<object, RuntimeState>(), lockTails = new Map<string, Promise<void>>();
const getState = (s: object): RuntimeState => { let st = states.get(s); if (!st) states.set(s, (st = { pendingEvictions: new Set(), keyEpochs: new Map(), clearAllEpoch: 0 })); return st; };
const bumpEpoch = (st: RuntimeState, k: string): number => { const n = (st.keyEpochs.get(k) ?? 0) + 1; st.keyEpochs.set(k, n); return n; };
const getEpoch = (st: RuntimeState, k: string): number => st.keyEpochs.get(k) ?? 0;
const normLimit = (v: unknown): number => typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.floor(v), 1), 500) : (defaultSettings.pageCacheLimit ?? 100);
const normComp = (v: unknown): OutputCompressionMode => v === "lite" || v === "full" || v === "ultra" ? v : "off";
const normTheme = (v: unknown): ThemeMode => v === "auto" || v === "light" || v === "dark" ? v : defaultSettings.themeMode;
const cacheUrlOf = (c: PageCache): string => normalizeCacheUrl(c.cacheKey ?? c.source.url);
const readOne = async <T>(s: typeof chrome.storage.local, k: string): Promise<T | undefined> => (await s.get(k))[k] as T | undefined;

function normalizeStoredSettings(stored: LegacySettings | undefined): { settings: Settings; shouldPersist: boolean } {
  const raw = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : undefined;
  const settings = { ...defaultSettings, ...raw } as Settings & Record<string, unknown>;
  let dirty = false;
  const hasOwn = (k: string) => Boolean(raw && Object.prototype.hasOwnProperty.call(raw, k));
  const migratedDefault = migrateLegacyDefaultProvider(typeof settings.defaultProvider === "string" ? settings.defaultProvider : "");
  if (migratedDefault.changed) { settings.defaultProvider = migratedDefault.next; dirty = true; }
  const tm = normTheme(settings.themeMode); if (settings.themeMode !== tm) { settings.themeMode = tm; dirty = true; }
  const lim = normLimit(settings.pageCacheLimit); if (settings.pageCacheLimit !== lim) { settings.pageCacheLimit = lim; dirty = true; }
  if (raw?.outputCompressionMode && !hasOwn("summaryOutputCompressionMode")) { settings.summaryOutputCompressionMode = normComp(raw.outputCompressionMode); dirty = true; }
  const cmp = normComp(settings.summaryOutputCompressionMode); if (settings.summaryOutputCompressionMode !== cmp) { settings.summaryOutputCompressionMode = cmp; dirty = true; }
  const sub: SubtitleTranslationTarget = settings.subtitleTranslationTarget === "en" ? "en" : "zh-Hans"; if (settings.subtitleTranslationTarget !== sub) { settings.subtitleTranslationTarget = sub; dirty = true; }
  if ("shortcut" in settings) { delete settings.shortcut; dirty = true; }
  for (const k of LEGACY_SETTINGS) if (k in settings) { delete settings[k]; dirty = true; }
  return { settings, shouldPersist: dirty };
}

function sameProvider(a: Partial<ProviderConfig>, b: ProviderConfig): boolean {
  if (a.name !== b.name || a.apiKey !== b.apiKey || a.baseUrl !== b.baseUrl || a.selectedModel !== b.selectedModel || !Array.isArray(a.models) || a.models.length !== b.models.length) return false;
  for (let i = 0; i < b.models.length; i += 1) {
    const am = a.models[i], bm = b.models[i];
    if (!am || am.id !== bm.id || am.label !== bm.label || am.enabled !== bm.enabled || (am.thinkingLevels?.length ?? 0) !== (bm.thinkingLevels?.length ?? 0)) return false;
    if (am.thinkingLevels && bm.thinkingLevels) for (let j = 0; j < bm.thinkingLevels.length; j += 1) if (am.thinkingLevels[j] !== bm.thinkingLevels[j]) return false;
  }
  return true;
}

function sanitizeProviders(stored: Partial<ProviderSettings> | undefined, deepseekWebModels?: ModelInfo[]): { providers: ProviderSettings; shouldPersist: boolean } {
  const next: ProviderSettings = { ...defaultProviders };
  let dirty = false;
  if (stored && typeof stored === "object") {
    for (const [id, raw] of Object.entries(stored)) {
      if (isLegacyOrForbiddenProviderId(id) || !raw || typeof raw !== "object") { dirty = true; continue; }
      const cfg = raw as Partial<ProviderConfig>;
      if (id === DEEPSEEK_WEB_PROVIDER_ID) {
        const norm = createDeepSeekWebProviderSettings(cfg.selectedModel, deepseekWebModels);
        next[id] = norm;
        if (!sameProvider(cfg, norm)) dirty = true;
        continue;
      }
      const rawModels = Array.isArray(cfg.models) ? cfg.models : (cfg.models !== undefined && (dirty = true), []);
      const models: ModelInfo[] = [];
      for (const m of rawModels) {
        if (!m || typeof m !== "object" || typeof m.id !== "string") { dirty = true; continue; }
        const tl = readModelThinkingLevels(m.thinkingLevels);
        models.push({ id: m.id, label: m.label || m.id, enabled: Boolean(m.enabled), ...(tl.length ? { thinkingLevels: tl } : {}) });
      }
      next[id] = {
        name: typeof cfg.name === "string" && cfg.name.trim() ? cfg.name.trim() : id,
        apiKey: typeof cfg.apiKey === "string" ? cfg.apiKey : "",
        baseUrl: typeof cfg.baseUrl === "string" ? cfg.baseUrl : "",
        selectedModel: typeof cfg.selectedModel === "string" ? cfg.selectedModel : "",
        models
      };
    }
  }
  if (!Object.prototype.hasOwnProperty.call(next, DEEPSEEK_WEB_PROVIDER_ID)) {
    next[DEEPSEEK_WEB_PROVIDER_ID] = createDeepSeekWebProviderSettings(undefined, deepseekWebModels); dirty = true;
  }
  return { providers: next, shouldPersist: dirty };
}

export async function readSettings(): Promise<Settings> {
  const { settings, shouldPersist } = normalizeStoredSettings(await readOne<LegacySettings>(chrome.storage.local, SETTINGS_KEY));
  if (shouldPersist) await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  return settings;
}
export const writeSettings = (settings: Settings): Promise<void> => chrome.storage.local.set({ [SETTINGS_KEY]: settings });
export async function readSettingsAndProviders(): Promise<{ settings: Settings; providers: ProviderSettings }> {
  const batch = await chrome.storage.local.get([SETTINGS_KEY, PROVIDERS_KEY]);
  const { settings, shouldPersist: ps } = normalizeStoredSettings(batch[SETTINGS_KEY] as LegacySettings | undefined);
  const { providers, shouldPersist: pp } = sanitizeProviders(batch[PROVIDERS_KEY] as Partial<ProviderSettings> | undefined, settings.deepseekWebModels);
  if (ps || pp) await chrome.storage.local.set({ ...(ps ? { [SETTINGS_KEY]: settings } : {}), ...(pp ? { [PROVIDERS_KEY]: providers } : {}) });
  return { settings, providers };
}
export const readProviders = async (): Promise<ProviderSettings> => (await readSettingsAndProviders()).providers;
export const writeProviders = async (providers: ProviderSettings): Promise<void> => {
  const settings = await readSettings();
  await chrome.storage.local.set({ [PROVIDERS_KEY]: sanitizeProviders(providers, settings.deepseekWebModels).providers });
};

export interface PanelBootstrapData { settings: Settings; providers: ProviderSettings; panelState?: PanelState; cache?: PageCache; }

export async function readPanelBootstrap(url: string, domain: string): Promise<PanelBootstrapData> {
  const storage = chrome.storage.local, st = getState(storage), norm = normalizeCacheUrl(url);
  const { key, legacyKey } = keysForNormalized(norm), stateKey = `ym:panelState:${domain}`;
  const batch = await storage.get([SETTINGS_KEY, PROVIDERS_KEY, stateKey, key, legacyKey]);
  const { settings, shouldPersist: ps } = normalizeStoredSettings(batch[SETTINGS_KEY] as LegacySettings | undefined);
  const { providers, shouldPersist: pp } = sanitizeProviders(batch[PROVIDERS_KEY] as Partial<ProviderSettings> | undefined, settings.deepseekWebModels);
  if (ps || pp) void storage.set({ ...(ps ? { [SETTINGS_KEY]: settings } : {}), ...(pp ? { [PROVIDERS_KEY]: providers } : {}) }).catch(() => undefined);
  const cache = st.pendingEvictions.has(key) ? undefined : resolveCached(norm, key, legacyKey, batch[key] as StoredPageCache | undefined, batch[legacyKey] as StoredPageCache | undefined, storage, st);
  return { settings, providers, panelState: batch[stateKey] as PanelState | undefined, cache };
}

function compactEntry(entry: PageCache, mdSame?: boolean): StoredPageCache {
  const source: SourcePayload = { ...entry.source }, compact: { md?: "text"; st?: "text" | "md" } = {};
  delete source.contentBlocks;
  delete source.images;
  let has = false;
  if (mdSame && source.sourceMarkdown === undefined) { compact.md = "text"; has = true; }
  else if (source.sourceMarkdown !== undefined && source.sourceMarkdown === source.text) { delete source.sourceMarkdown; compact.md = "text"; has = true; }
  if (source.sourceText !== undefined) {
    if (source.sourceText === source.text) { delete source.sourceText; compact.st = "text"; has = true; }
    else if (source.sourceMarkdown !== undefined && source.sourceText === source.sourceMarkdown) { delete source.sourceText; compact.st = "md"; has = true; }
    else delete source.sourceText;
  }
  return has ? { ...entry, source, _sourceCompact: compact } : { ...entry, source };
}

function hydrateEntry(raw: StoredPageCache): PageCache {
  const c = raw._sourceCompact;
  if (!c) return raw;
  const source: SourcePayload = { ...raw.source };
  if (c.md === "text" && source.sourceMarkdown === undefined) source.sourceMarkdown = source.text;
  if (c.st === "text" && source.sourceText === undefined) source.sourceText = source.text;
  else if (c.st === "md" && source.sourceText === undefined) source.sourceText = source.sourceMarkdown ?? source.text;
  const rest = { ...raw }; delete rest._sourceCompact;
  return { ...rest, source };
}

function resolveCached(norm: string, key: string, legacyKey: string, direct: StoredPageCache | undefined, legacy: StoredPageCache | undefined, storage: typeof chrome.storage.local, st: RuntimeState): PageCache | undefined {
  const migrated = !direct && Boolean(legacy && cacheUrlOf(legacy) === norm);
  const raw = migrated ? legacy : direct;
  if (!raw || cacheUrlOf(raw) !== norm) return undefined;
  const hydrated = hydrateEntry(raw), now = Date.now(), ep = getEpoch(st, key), caEp = st.clearAllEpoch;
  if (st.index) st.index[key] = now;
  void touchAccess(storage, st, key, legacyKey, now, ep, caEp, migrated ? raw : undefined);
  return { ...hydrated, cacheKey: norm, lastAccessedAt: now };
}

async function touchAccess(storage: typeof chrome.storage.local, st: RuntimeState, key: string, legacyKey: string, ts: number, ep: number, caEp: number, migrate?: StoredPageCache): Promise<void> {
  try {
    if (migrate) {
      await withLock(legacyKey, async () => {
        if (st.clearAllEpoch !== caEp || getEpoch(st, key) !== ep) return;
        await storage.set({ [key]: compactEntry({ ...hydrateEntry(migrate), lastAccessedAt: ts }) });
        await storage.remove(legacyKey);
      });
    }
    await withLock(PAGE_CACHE_INDEX_KEY, async () => {
      if (st.clearAllEpoch !== caEp || getEpoch(st, key) !== ep || st.pendingEvictions.has(key)) return;
      const idx = await ensureIndex(storage, st);
      if (st.clearAllEpoch !== caEp || getEpoch(st, key) !== ep || st.pendingEvictions.has(key)) return;
      if (migrate) delete idx[legacyKey];
      idx[key] = Math.max(idx[key] ?? 0, ts);
      await storage.set({ [PAGE_CACHE_INDEX_KEY]: { ...idx } });
    });
  } catch { /* best-effort */ }
}

async function ensureIndex(storage: typeof chrome.storage.local, st: RuntimeState, preloaded?: PageCacheIndex): Promise<PageCacheIndex> {
  if (st.index) return st.index;
  const cand = preloaded ?? (await readOne<PageCacheIndex>(storage, PAGE_CACHE_INDEX_KEY));
  if (cand && typeof cand === "object" && !Array.isArray(cand)) return (st.index = { ...cand });
  const all = await storage.get(null), built: PageCacheIndex = {};
  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith(PAGE_CACHE_PREFIX)) continue;
    const c = v && typeof v === "object" ? (v as Partial<PageCache>) : undefined;
    built[k] = [c?.lastAccessedAt, c?.summaryMeta?.generatedAt, c?.source?.capturedAt].find((n) => typeof n === "number" && Number.isFinite(n)) ?? 0;
  }
  return (st.index = built);
}

export async function readPageCache(url: string): Promise<PageCache | undefined> {
  const storage = chrome.storage.local, st = getState(storage), norm = normalizeCacheUrl(url), { key, legacyKey } = keysForNormalized(norm);
  let res: PageCache | undefined;
  await withLock(legacyKey, async () => {
    if (st.pendingEvictions.has(key)) return;
    const batch = await storage.get([key, legacyKey]);
    res = resolveCached(norm, key, legacyKey, batch[key] as StoredPageCache | undefined, batch[legacyKey] as StoredPageCache | undefined, storage, st);
  });
  return res;
}

export interface WritePageCacheOptions { sourceMarkdownSameAsText?: boolean; pageCacheLimit?: number; }

export async function writePageCache(url: string, cache: PageCache, options?: WritePageCacheOptions): Promise<void> {
  const storage = chrome.storage.local, st = getState(storage), reads: string[] = [];
  if (options?.pageCacheLimit === undefined) reads.push(SETTINGS_KEY);
  if (!st.index) reads.push(PAGE_CACHE_INDEX_KEY);
  const batch = reads.length ? await storage.get(reads) : {};
  let limit = options?.pageCacheLimit;
  if (limit === undefined) {
    const { settings, shouldPersist } = normalizeStoredSettings(batch[SETTINGS_KEY] as LegacySettings | undefined);
    if (shouldPersist) void storage.set({ [SETTINGS_KEY]: settings }).catch(() => undefined);
    limit = settings.pageCacheLimit ?? defaultSettings.pageCacheLimit ?? 100;
  }
  const norm = normalizeCacheUrl(url), { key, legacyKey } = keysForNormalized(norm), now = Date.now(), caEp = st.clearAllEpoch;
  const stored = compactEntry({ ...cache, cacheKey: norm, lastAccessedAt: now }, options?.sourceMarkdownSameAsText);
  let evict: Array<{ key: string; epoch: number }> = [];
  await withLock(legacyKey, async () => withLock(PAGE_CACHE_INDEX_KEY, async () => {
    st.pendingEvictions.delete(key); bumpEpoch(st, key);
    const idx = await ensureIndex(storage, st, batch[PAGE_CACHE_INDEX_KEY] as PageCacheIndex | undefined);
    idx[key] = now;
    let rmLegacy = false;
    if (legacyKey in idx) {
      const leg = await readOne<StoredPageCache>(storage, legacyKey);
      if (leg && cacheUrlOf(leg) === norm) { rmLegacy = true; delete idx[legacyKey]; }
    }
    const entries = Object.entries(idx), extra = entries.length - normLimit(limit);
    if (extra > 0) {
      evict = entries.filter(([k]) => k !== key).sort((a, b) => a[1] - b[1]).slice(0, extra).map(([ek]) => {
        delete idx[ek]; st.pendingEvictions.add(ek); return { key: ek, epoch: bumpEpoch(st, ek) };
      });
    }
    await storage.set({ [key]: stored, [PAGE_CACHE_INDEX_KEY]: { ...idx } });
    if (rmLegacy) await storage.remove(legacyKey);
  }));
  if (evict.length) {
    void Promise.all(evict.map(({ key: ek, epoch }) => withLock(legacyOfStorageKey(ek), async () => {
      try { if (st.clearAllEpoch === caEp && getEpoch(st, ek) === epoch) await storage.remove(ek); }
      finally { if (getEpoch(st, ek) === epoch) st.pendingEvictions.delete(ek); }
    }))).catch(() => undefined);
  }
}

export async function clearPageCache(url: string): Promise<void> {
  const storage = chrome.storage.local, st = getState(storage), norm = normalizeCacheUrl(url), { key, legacyKey } = keysForNormalized(norm);
  await withLock(legacyKey, async () => withLock(PAGE_CACHE_INDEX_KEY, async () => {
    bumpEpoch(st, key); st.pendingEvictions.delete(key);
    await storage.remove(key);
    const leg = await readOne<StoredPageCache>(storage, legacyKey), rmLeg = Boolean(leg && cacheUrlOf(leg) === norm);
    if (rmLeg) await storage.remove(legacyKey);
    const idx = st.index ?? (await readOne<PageCacheIndex>(storage, PAGE_CACHE_INDEX_KEY));
    if (idx && typeof idx === "object" && !Array.isArray(idx) && (key in idx || (rmLeg && legacyKey in idx))) {
      const next = { ...idx }; delete next[key]; if (rmLeg) delete next[legacyKey];
      st.index = next; await storage.set({ [PAGE_CACHE_INDEX_KEY]: { ...next } });
    }
  }));
}

export async function clearPageCaches(): Promise<void> {
  const storage = chrome.storage.local, st = getState(storage);
  await withLock(PAGE_CACHE_INDEX_KEY, async () => {
    st.clearAllEpoch += 1; st.pendingEvictions.clear();
    const keys = Object.keys(await storage.get(null)).filter((k) => k.startsWith(PAGE_CACHE_PREFIX));
    for (let i = 0; i < keys.length; i += 1) bumpEpoch(st, keys[i]);
    if (keys.length) await storage.remove(keys);
    st.index = {}; await storage.set({ [PAGE_CACHE_INDEX_KEY]: {} });
  });
}

export const readPanelState = (domain: string): Promise<PanelState | undefined> => readOne<PanelState>(chrome.storage.local, `ym:panelState:${domain}`);
export const writePanelState = (domain: string, state: PanelState): Promise<void> => chrome.storage.local.set({ [`ym:panelState:${domain}`]: state });

export function normalizeCacheUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    const host = url.hostname.toLowerCase();
    if (host === "youtu.be") {
      const segs = url.pathname.split("/").filter(Boolean);
      if (segs.length === 1 && segs[0]) { url.hostname = "www.youtube.com"; url.pathname = "/watch"; url.searchParams.set("v", segs[0]); }
    } else if (host === "m.youtube.com" || host === "youtube.com") url.hostname = "www.youtube.com";
    else if (host === "m.bilibili.com" || host === "bilibili.com") url.hostname = "www.bilibili.com";
    if (url.search) {
      const h = url.hostname.toLowerCase();
      const isYt = h === "youtu.be" || h === "youtube.com" || h.endsWith(".youtube.com") || h.endsWith(".youtube-nocookie.com");
      const isBi = !isYt && (h === "bilibili.com" || h.endsWith(".bilibili.com") || h === "b23.tv");
      const isDy = !isYt && !isBi && (h === "douyin.com" || h.endsWith(".douyin.com") || h === "v.douyin.com");
      const kept: Array<[string, string]> = [];
      for (const [k, v] of url.searchParams) {
        const l = k.toLowerCase();
        if (l.startsWith("utm_") || TRACKING_KEYS.has(l)) continue;
        if (isYt ? (k === "v" || k === "list") : isBi ? (k === "p" ? v !== "1" : k === "aid" || k === "bvid" || k === "cid") : isDy ? k === "modal_id" : true) kept.push([k, v]);
      }
      if (kept.length > 1) kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      url.search = kept.length ? `?${new URLSearchParams(kept).toString()}` : "";
    }
    return url.toString();
  } catch { const h = value.indexOf("#"); return h >= 0 ? value.slice(0, h) : value; }
}

function keysForNormalized(norm: string): { key: string; legacyKey: string } {
  let djb = 5381, f1 = 0x811c9dc5, f2 = 0x9e3779b9;
  for (let i = 0; i < norm.length; i += 1) {
    const c = norm.charCodeAt(i);
    djb = (djb * 33) ^ c; f1 = Math.imul(f1 ^ c, 0x01000193); f2 = Math.imul(f2 ^ (c + i), 0x85ebca6b);
  }
  const leg = (djb >>> 0).toString(36);
  return { key: `${PAGE_CACHE_PREFIX}${leg}_${(f1 >>> 0).toString(36)}${(f2 >>> 0).toString(36)}`, legacyKey: `${PAGE_CACHE_PREFIX}${leg}` };
}

const legacyOfStorageKey = (k: string): string => {
  const rest = k.slice(PAGE_CACHE_PREFIX.length), u = rest.indexOf("_");
  return `${PAGE_CACHE_PREFIX}${u >= 0 ? rest.slice(0, u) : rest}`;
};

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let lk = key;
  if (key.startsWith(PAGE_CACHE_PREFIX)) {
    const r = key.slice(PAGE_CACHE_PREFIX.length), u = r.indexOf("_"), c = r.indexOf(":"), cut = u >= 0 && c >= 0 ? Math.min(u, c) : Math.max(u, c);
    if (cut > 0) lk = `${PAGE_CACHE_PREFIX}${r.slice(0, cut)}`;
  }
  const locks = (globalThis as { navigator?: { locks?: { request: <R>(n: string, cb: () => Promise<R>) => Promise<R> } } }).navigator?.locks;
  if (locks) return locks.request(lk, fn);
  const prev = lockTails.get(lk) ?? Promise.resolve();
  let release!: () => void;
  const cur = new Promise<void>((r) => { release = r; });
  lockTails.set(lk, cur);
  await prev;
  try { return await fn(); } finally { release(); if (lockTails.get(lk) === cur) lockTails.delete(lk); }
}
