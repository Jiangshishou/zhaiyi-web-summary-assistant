import { isTranscriptSource } from "./panelSubtitle";
import type { SourcePayload } from "../shared/types";

type FullChainRoute = "cache-hit" | "generated" | "error";
export type FullChainStageName = "mount" | "settings" | "cache" | "extraction" | "summary" | "render";
export interface FullChainStageRecord { ok: boolean; durationMs: number; hit?: boolean; route?: string; providerFirstChunkMs?: number; providerDurationMs?: number; parseDurationMs?: number; }
interface FullChainTraceState { traceId: string; startedAt: number; page?: { host: string; pathname: string }; stages: Partial<Record<FullChainStageName, FullChainStageRecord>>; sourceKind?: SourcePayload["sourceKind"]; }
export interface FullChainDiagnostic {
  traceId: string; ok: boolean; route: FullChainRoute; sourceKind?: SourcePayload["sourceKind"];
  page?: { host: string; pathname: string }; totalMs: number;
  stages: Partial<Record<FullChainStageName, FullChainStageRecord>>; error?: { stage: string; message: string };
}

const ERROR_STAGE_PRIORITY: FullChainStageName[] = ["summary", "extraction", "cache", "settings", "mount"];

export class FullChainTracer {
  private trace?: FullChainTraceState;
  private last?: FullChainDiagnostic;
  get active(): FullChainTraceState | undefined { return this.trace; }
  get lastDiagnostic(): FullChainDiagnostic | undefined { return this.last; }

  start(): FullChainTraceState {
    this.last = undefined;
    let page: { host: string; pathname: string } | undefined;
    try { const u = new URL(location.href); page = { host: u.host, pathname: u.pathname || "/" }; } catch { /* ignore */ }
    return (this.trace = { traceId: createPanelRequestId("trace"), startedAt: Date.now(), page, stages: {} });
  }
  ensure(): FullChainTraceState { return this.trace ?? this.start(); }
  clear(trace: FullChainTraceState): void { if (this.trace === trace) this.trace = undefined; }
  setSourceKind(sourceKind: SourcePayload["sourceKind"]): void { if (this.trace) this.trace.sourceKind = sourceKind; }
  stageFailed(name: FullChainStageName): boolean { return this.trace?.stages[name]?.ok === false; }
  recordStage(name: FullChainStageName, stage: FullChainStageRecord): void { if (this.trace) this.trace.stages[name] = stage; }

  async timeStage<T>(name: FullChainStageName, action: () => Promise<T>, extra?: (value: T) => Partial<FullChainStageRecord>): Promise<T> {
    if (!this.trace) return action();
    const startedAt = Date.now();
    try {
      const value = await action();
      this.recordStage(name, { ok: true, durationMs: elapsedMs(startedAt), ...(extra ? extra(value) : {}) });
      return value;
    } catch (error) {
      this.recordStage(name, { ok: false, durationMs: elapsedMs(startedAt) });
      throw error;
    }
  }

  finish(route: FullChainRoute, ok: boolean, options: { stage?: string; error?: unknown } = {}): void {
    const trace = this.trace;
    if (!trace) return;
    const msg = typeof options.error === "string" ? options.error : options.error instanceof Error ? options.error.message : String(options.error ?? "");
    const diagnostic: FullChainDiagnostic = {
      traceId: trace.traceId, ok, route, totalMs: elapsedMs(trace.startedAt), stages: trace.stages,
      ...(trace.sourceKind ? { sourceKind: trace.sourceKind } : {}), ...(trace.page ? { page: trace.page } : {}),
      ...(options.stage || options.error !== undefined ? { error: { stage: options.stage ?? "unknown", message: msg.replace(/\s+/gu, " ").trim().slice(0, 240) || "unknown error" } } : {})
    };
    this.trace = undefined; this.last = diagnostic;
    try { console.info("[YouMind] full-chain diagnostic", diagnostic); } catch { /* ignore */ }
  }

  resolveErrorStage(): string { return ERROR_STAGE_PRIORITY.find((s) => this.trace?.stages[s]?.ok === false) ?? "unknown"; }
}

export function createPanelRequestId(prefix: string): string {
  const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${rand}`;
}
export function elapsedMs(startedAt: number): number { return Math.max(0, Date.now() - startedAt); }
export function fullChainSourceRoute(source: SourcePayload): string {
  return isTranscriptSource(source.sourceKind) ? "video-transcript" : source.sourceKind === "fallback" ? "fallback-readable" : "generic-readable";
}
