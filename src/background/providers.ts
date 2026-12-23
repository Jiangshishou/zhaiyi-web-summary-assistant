import type { CompletionProvider, CompletionRequest } from "./summarizer";
import { completeDeepSeekWeb, listDeepSeekWebModels } from "./deepseekWeb";
import { readModelThinkingLevels } from "../shared/modelThinking";
import { readArray, readRecord } from "../shared/jsonRead";
import type { ModelInfo, ProviderConfig, ProviderId } from "../shared/types";
import type { BuiltInProviderId } from "./providerCapabilities";

interface ProviderAdapter extends CompletionProvider {
  id: ProviderId;
  listModels(config: ProviderConfig): Promise<ModelInfo[]>;
}

type CustomShape = "chat-completions" | "messages";
type StreamingResponse = Response & { body: ReadableStream<Uint8Array> };
const MAX_RETRY_AFTER_MS = 5_000;

export const providerAdapters: Record<BuiltInProviderId, ProviderAdapter> = {
  "deepseek-web": { id: "deepseek-web", listModels: listDeepSeekWebModels, complete: completeDeepSeekWeb }
};

export function resolveProviderAdapter(providerId: ProviderId): ProviderAdapter {
  if (Object.hasOwn(providerAdapters, providerId)) return providerAdapters[providerId as BuiltInProviderId];
  return {
    id: providerId,
    listModels: (config) => listCustomModels(config, customLabel(providerId, config)),
    complete: (config, req, onChunk) => completeCustom(config, req, onChunk, customLabel(providerId, config))
  };
}

const customLabel = (id: ProviderId, config: ProviderConfig): string => config.name?.trim() || id || "服务商";
const customHeaders = (config: ProviderConfig): Record<string, string> => ({
  Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json"
});
const readOptionalString = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const readStreamText = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new Error("服务商返回的数据无法识别");
  return value as Record<string, unknown>;
}

function assertApiKey(config: ProviderConfig, label: string): void {
  if (!config.apiKey.trim()) throw new Error(`${label} 还没有填写 API Key，请先在设置里填写`);
}

function resolveEndpoints(config: ProviderConfig, label: string): { completionUrl: string; modelsUrl: string; shape: CustomShape } {
  const base = config.baseUrl?.trim().replace(/\/+$/u, "");
  if (!base) throw new Error(`${label} 还没有填写服务地址，请先在设置里填写`);
  if (/\/v1\/messages$/iu.test(base)) return { completionUrl: base, modelsUrl: `${base.replace(/\/messages$/iu, "")}/models`, shape: "messages" };
  if (/\/v1\/chat\/completions$/iu.test(base)) return { completionUrl: base, modelsUrl: `${base.replace(/\/chat\/completions$/iu, "")}/models`, shape: "chat-completions" };
  return { completionUrl: `${base}/chat/completions`, modelsUrl: `${base}/models`, shape: "chat-completions" };
}

async function listCustomModels(config: ProviderConfig, label: string): Promise<ModelInfo[]> {
  assertApiKey(config, label);
  const { modelsUrl } = resolveEndpoints(config, label);
  const json = await requestJson(modelsUrl, { headers: { Authorization: `Bearer ${config.apiKey}` } });
  return readArray(requireRecord(json).data)
    .map(readRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item?.id))
    .map((item) => {
      const id = String(item.id);
      const thinkingLevels = readModelThinkingLevels(item.thinkingLevels ?? item.thinking_levels);
      return { id, label: id, ...(thinkingLevels.length ? { thinkingLevels } : {}) };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function completeCustom(
  config: ProviderConfig,
  request: CompletionRequest,
  onChunk: ((chunk: string) => void) | undefined,
  label: string
): Promise<string> {
  assertApiKey(config, label);
  if (!config.selectedModel.trim()) throw new Error(`${label} 还没有选择模型，请先在设置里选择`);
  const { completionUrl, shape } = resolveEndpoints(config, label);
  const isMessages = shape === "messages";
  const hasImages = Boolean(request.images?.length);
  const userContent = !hasImages
    ? request.user
    : isMessages
      ? [
          { type: "text", text: request.user },
          ...request.images!.map((img) => ({
            type: "image",
            source: { type: "base64", media_type: img.mimeType, data: img.base64 }
          }))
        ]
      : [
          { type: "text", text: request.user },
          ...request.images!.map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64}` }
          }))
        ];
  const bodyBase = isMessages
    ? { model: config.selectedModel, max_tokens: request.expectJson ? 4096 : 2048, temperature: 0.2, system: request.system, messages: [{ role: "user", content: userContent }] }
    : {
        model: config.selectedModel,
        messages: [{ role: "system", content: request.system }, { role: "user", content: userContent }],
        temperature: 0.2,
        ...(request.thinking?.thinking ? { thinking: request.thinking.thinking } : {}),
        ...(request.thinking?.reasoningEffort ? { reasoning_effort: request.thinking.reasoningEffort } : {}),
        ...(request.expectJson && !onChunk ? { response_format: { type: "json_object" } } : {})
      };

  if (!onChunk) {
    const json = requireRecord(await requestJson(completionUrl, { method: "POST", headers: customHeaders(config), body: JSON.stringify(bodyBase) }));
    const raw = isMessages
      ? readArray(json.content).map(readRecord).find((i) => i?.type === "text" && typeof i.text === "string")?.text
      : readRecord(readRecord(readArray(json.choices)[0])?.message)?.content;
    const text = readOptionalString(raw);
    if (!text) throw new Error(`${label} 没有返回文字内容`);
    return text;
  }

  const response = await requestStreamingResponse(completionUrl, { method: "POST", headers: customHeaders(config), body: JSON.stringify({ ...bodyBase, stream: true }) }, label);
  return readStreamingResponse(response.body, (line) => readSseDelta(line, isMessages), onChunk);
}

async function requestStreamingResponse(url: string, init: RequestInit, label: string): Promise<StreamingResponse> {
  let response = await fetch(url, init);
  const retryAfterMs = response.status === 429 ? readRetryAfterMs(response.headers.get("Retry-After")) : undefined;
  if (!response.ok && retryAfterMs !== undefined && retryAfterMs <= MAX_RETRY_AFTER_MS) {
    await response.body?.cancel().catch(() => undefined);
    await new Promise((r) => setTimeout(r, retryAfterMs));
    response = await fetch(url, init);
  }
  if (!response.ok || !response.body) throw await buildRequestError(response, label);
  return response as StreamingResponse;
}

function readRetryAfterMs(value: string | null): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1_000 : undefined;
  const date = Date.parse(trimmed);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function buildRequestError(response: Response, label: string): Promise<Error> {
  const status = [response.status, response.statusText].filter(Boolean).join(" ");
  const text = (await response.text()).replace(/\s+/gu, " ").trim();
  let detail = "";
  if (text) {
    try {
      const p = readRecord(JSON.parse(text));
      const e = readRecord(p?.error);
      detail = (readOptionalString(e?.message) ?? readOptionalString(e?.detail) ?? readOptionalString(p?.message)
        ?? readOptionalString(p?.detail) ?? readOptionalString(p?.error_description) ?? readOptionalString(p?.error))?.slice(0, 300)
        ?? "服务商返回了错误";
    } catch {
      detail = text.slice(0, 300);
    }
  }
  return new Error(`${label} 请求失败（${status}）${detail ? `：${detail}` : ""}`);
}

async function readStreamingResponse(
  body: ReadableStream<Uint8Array>,
  readContent: (line: string) => string | undefined,
  onChunk: (chunk: string) => void
): Promise<string> {
  let accumulated = "";
  let buffer = "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      let batch = "";
      for (const line of lines) {
        const content = readContent(line);
        if (content) { accumulated += content; batch += content; }
      }
      if (batch) onChunk(batch);
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const content = readContent(buffer);
      if (content) { accumulated += content; onChunk(content); }
    }
  } finally {
    reader.releaseLock();
  }
  return accumulated;
}

function readSseDelta(line: string, isMessages: boolean): string | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return undefined;
  const data = trimmed.slice(5).trim();
  if (!data || data === "[DONE]") return undefined;
  try {
    const json = JSON.parse(data) as Record<string, unknown>;
    if (isMessages) return json.type === "content_block_delta" ? readStreamText(readRecord(json.delta)?.text) : undefined;
    return readStreamText(readRecord(readRecord(readArray(json.choices)[0])?.delta)?.content);
  } catch {
    return undefined;
  }
}

async function requestJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${text.slice(0, 300)}`);
  return text ? (JSON.parse(text) as unknown) : {};
}
