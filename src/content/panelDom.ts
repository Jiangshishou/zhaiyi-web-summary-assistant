export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export const prefersReducedMotion = (): boolean =>
  typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "true");
  ta.style.cssText = "position:fixed;left:-9999px;top:0";
  document.documentElement.append(ta);
  ta.select();
  try { if (!document.execCommand("copy")) throw new Error("Clipboard copy failed"); }
  finally { ta.remove(); }
}

export const cssEscape = (value: string): string =>
  globalThis.CSS?.escape ? globalThis.CSS.escape(value) : value.replace(/["\\]/g, "\\$&");

export function clearMotionAttribute(element: HTMLElement, attribute: string, delayMs: number): void {
  window.setTimeout(() => { if (element.isConnected) element.removeAttribute(attribute); }, delayMs);
}
