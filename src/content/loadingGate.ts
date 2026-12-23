interface LoadingGateOptions { delayMs?: number; minShowMs?: number; onVisibleChange: (visible: boolean) => void; }
export interface LoadingGate { start(): void; stop(): void; reset(): void; destroy(): void; }

export function createLoadingGate({ delayMs = 300, minShowMs = 500, onVisibleChange }: LoadingGateOptions): LoadingGate {
  let running = false, visible = false, shownAt = 0, timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => { clearTimeout(timer); timer = undefined; };
  const hide = () => { timer = undefined; if (!visible) return; visible = false; onVisibleChange(false); };
  const reset = () => { running = false; cancel(); hide(); };
  return {
    start() {
      if (running) return;
      running = true; cancel();
      if (!visible) timer = setTimeout(() => { timer = undefined; visible = true; shownAt = Date.now(); onVisibleChange(true); }, Math.max(0, delayMs));
    },
    stop() {
      if (!running) return;
      running = false; cancel();
      if (!visible) return;
      const rem = Math.max(0, minShowMs - (Date.now() - shownAt));
      if (rem === 0) hide(); else timer = setTimeout(hide, rem);
    },
    reset,
    destroy: reset
  };
}
