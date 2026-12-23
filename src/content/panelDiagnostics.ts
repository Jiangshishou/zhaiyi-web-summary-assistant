import { DEEPSEEK_WEB_PROVIDER_ID } from "../shared/deepseekWeb";
import { diagnosticStatusLabel } from "../shared/sourceStatus";
import type { FullChainDiagnostic, FullChainStageName } from "./fullChainTrace";
import type { PageCache, ProviderId, ProviderSettings, Settings } from "../shared/types";

type PanelProviderEndpointMode = "deepseek-web" | "chat-completions" | "messages" | "unknown";
interface PanelProviderDiagnostics { origin?: string; endpointMode?: PanelProviderEndpointMode; streaming?: boolean; }
interface DiagnosticPackageInput { cache?: PageCache; diagnostic?: FullChainDiagnostic; providerDiagnostics?: PanelProviderDiagnostics; }

const STAGE_ORDER: FullChainStageName[] = ["mount", "settings", "cache", "extraction", "summary", "render"];
const MODEL_OUTPUT_PARSE_FAILURE_REGEX = /模型返回的摘要 JSON 无法解析|模型返回的摘要不是对象|补全请求仍缺少有效 sections\/points|缺少 final\.summary|模型仅返回占位摘要/u;
const ERROR_RULES: Array<[RegExp, string]> = [
  [/(?:^|\D)429(?:\D|$)|rate.?limit|too many requests/u, "rate-limit"],
  [/quota|insufficient_quota|billing|余额|额度|配额/u, "quota"],
  [/network|failed to fetch|timeout|timed out|econnreset|enotfound|连接|网络/u, "network"],
  [/(?:^|\D)(401|403)(?:\D|$)|unauthorized|forbidden|api key|认证|鉴权|权限/u, "auth"]
];
const fmtMs = (v: number): string => `${Math.round(v)} ms`;

export function formatUserVisibleDiagnosticPackage({ cache, diagnostic, providerDiagnostics }: DiagnosticPackageInput): string {
  if (!cache && !diagnostic) return "";
  const source = cache?.source;
  let page = diagnostic?.page;
  if (!page && source?.url) { try { const u = new URL(source.url); page = { host: u.host, pathname: u.pathname || "/" }; } catch { /* ignore */ } }
  let version: string | undefined;
  try { version = (globalThis as { chrome?: { runtime?: { getManifest?: () => { version?: string } } } }).chrome?.runtime?.getManifest?.().version || undefined; } catch { /* ignore */ }
  const sourceKind = diagnostic?.sourceKind ?? source?.sourceKind;
  const lines = ["# 摘意诊断信息"];
  if (version) lines.push("", `插件版本：${version}`);
  if (page) lines.push(`页面：${page.host}${page.pathname}`);
  if (diagnostic?.traceId) lines.push(`追踪编号：${diagnostic.traceId}`);
  if (diagnostic?.route) lines.push(`处理路径：${diagnostic.route}`);
  if (sourceKind) lines.push(`内容类型：${sourceKind}`);
  if (source?.title) lines.push(`来源标题：${source.title}`);
  if (source?.text !== undefined) lines.push(`来源字数：${source.text.length}`);

  const summaryLines: string[] = [];
  const meta = cache?.summaryMeta, t = meta?.timing;
  if (meta?.providerId || meta?.model) summaryLines.push(`服务商：${meta.providerId || "unknown"} / ${meta.model || "unknown"}`);
  if (providerDiagnostics) {
    const p = providerDiagnostics;
    const facts = [p.origin ? `origin=${p.origin}` : "", p.endpointMode ? `endpoint=${p.endpointMode}` : "", p.streaming !== undefined ? `streaming=${p.streaming ? "yes" : "no"}` : ""].filter(Boolean);
    if (facts.length) summaryLines.push(`服务商诊断：${facts.join("；")}`);
  }
  if (t) {
    if (t.mode) summaryLines.push(`模式：${t.mode}`);
    summaryLines.push(`总计：${fmtMs(t.totalMs)}`);
    if (t.providerFirstChunkMs !== undefined) summaryLines.push(`首段：${fmtMs(t.providerFirstChunkMs)}`);
    if (t.providerDurationMs !== undefined) summaryLines.push(`服务商耗时：${fmtMs(t.providerDurationMs)}`);
    if (t.parseDurationMs !== undefined) summaryLines.push(`解析：${fmtMs(t.parseDurationMs)}`);
    if (t.chunkCount !== undefined || t.chunkConcurrency !== undefined) summaryLines.push(`分块：${t.chunkCount ?? "unknown"} 段，并发 ${t.chunkConcurrency ?? "unknown"}`);
    if (t.chunkDurationMs !== undefined) summaryLines.push(`分块耗时：${fmtMs(t.chunkDurationMs)}`);
    if (t.synthesisDurationMs !== undefined) summaryLines.push(`合成：${fmtMs(t.synthesisDurationMs)}`);
  }
  if (summaryLines.length) lines.push("", "## 摘要", ...summaryLines);

  if (diagnostic?.error) {
    lines.push("", "## 错误", `错误：${diagnostic.error.stage} - ${diagnostic.error.message}`);
    const kind = MODEL_OUTPUT_PARSE_FAILURE_REGEX.test(diagnostic.error.message) ? "" : ERROR_RULES.find(([re]) => re.test(diagnostic.error!.message.toLowerCase()))?.[1] ?? "";
    if (kind) lines.push(`错误类型：${kind}`);
  }
  if (diagnostic?.stages && Object.keys(diagnostic.stages).length > 0) {
    lines.push("", "## 处理链路");
    for (const name of STAGE_ORDER) {
      const s = diagnostic.stages[name];
      if (!s) continue;
      const parts = [s.ok ? "ok" : "failed", ...(s.hit !== undefined ? [s.hit ? "hit" : "miss"] : []), ...(s.route ? [s.route] : []), fmtMs(s.durationMs)];
      lines.push(`- ${name}：${parts.join("，")}`);
    }
  }
  const d = source?.extractionDiagnostics;
  if (d && (d.stages.length || d.lowConfidence)) {
    lines.push("", "## 抽取详情", `低置信：${d.lowConfidence ? "是" : "否"}`);
    for (const stage of d.stages ?? []) {
      lines.push(`- ${stage.label}：${diagnosticStatusLabel(stage.status)}${stage.detail ? `。${stage.detail}` : ""}`);
      for (const fact of stage.facts ?? []) lines.push(`  - ${fact.label}：${fact.value}`);
    }
  }
  return lines.join("\n");
}

export function buildPanelProviderDiagnostics(
  providerId: ProviderId | undefined, providers: ProviderSettings | undefined, settings: Settings | undefined
): PanelProviderDiagnostics | undefined {
  const id = providerId || settings?.defaultProvider;
  if (!id) return undefined;
  const config = providers && Object.hasOwn(providers, id) ? providers[id] : undefined;
  const baseUrl = config?.baseUrl?.trim();
  let origin: string | undefined, path = "";
  if (baseUrl) {
    try { const parsed = new URL(baseUrl); origin = parsed.origin; path = parsed.pathname.replace(/\/+$/u, ""); }
    catch { path = baseUrl.replace(/[?#].*$/u, "").replace(/\/+$/u, ""); }
  }
  const endpointMode: PanelProviderEndpointMode = id === DEEPSEEK_WEB_PROVIDER_ID ? "deepseek-web"
    : !path ? (baseUrl ? "chat-completions" : "unknown")
    : /\/v1\/messages$/iu.test(path) ? "messages" : "chat-completions";
  return { ...(origin ? { origin } : {}), endpointMode, streaming: id === DEEPSEEK_WEB_PROVIDER_ID || config ? true : undefined };
}
