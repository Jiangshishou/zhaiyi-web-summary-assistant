export interface OverlayRect { left: number; right: number; top: number; bottom: number; }
interface OverlaySize { width: number; height: number; }
export type OverlaySide = "down" | "up";
interface FloatingMenuLayout { side: OverlaySide; maxHeight: number; offsetX: number; transformOrigin: string; }

const MENU_GAP = 8;

export function computeFloatingMenuLayout(triggerRect: OverlayRect, menuSize: OverlaySize, boundaryRect: OverlayRect, preferredSide: OverlaySide = "down"): FloatingMenuLayout {
  const height = Math.max(0, menuSize.height);
  const space = {
    down: Math.max(0, boundaryRect.bottom - Math.max(triggerRect.bottom, boundaryRect.top) - MENU_GAP),
    up: Math.max(0, Math.min(triggerRect.top, boundaryRect.bottom) - boundaryRect.top - MENU_GAP)
  };
  const alt: OverlaySide = preferredSide === "down" ? "up" : "down";
  const side = space[preferredSide] < height && space[alt] > space[preferredSide] ? alt : preferredSide;
  const left = Math.min(Math.max(triggerRect.left, boundaryRect.left), Math.max(boundaryRect.left, boundaryRect.right - Math.max(0, menuSize.width)));
  return { side, maxHeight: Math.min(height, space[side]), offsetX: left - triggerRect.left, transformOrigin: `${side === "down" ? "top" : "bottom"} left` };
}

export function computeIconTooltipShiftX(triggerRect: OverlayRect, tooltipWidth: number, boundaryRect: OverlayRect, margin = 8): number {
  const half = Math.max(0, tooltipWidth) / 2, inset = Math.max(0, margin), center = (triggerRect.left + triggerRect.right) / 2;
  const minCenter = boundaryRect.left + inset + half, maxCenter = boundaryRect.right - inset - half;
  return (minCenter > maxCenter ? (boundaryRect.left + boundaryRect.right) / 2 : Math.min(Math.max(center, minCenter), maxCenter)) - center;
}

export function attachOverlayDismissOnExternalScroll(
  container: HTMLElement | ShadowRoot, menuEl: HTMLElement, onDismiss: () => void,
  getExtraInsideElements?: () => Iterable<HTMLElement | null | undefined>
): () => void {
  const targets = [...new Set<EventTarget>([container, container.ownerDocument, container.ownerDocument.defaultView ?? container])];
  let active = true;
  const cleanup = (): void => {
    if (!active) return;
    active = false;
    for (const t of targets) { t.removeEventListener("wheel", onScroll, true); t.removeEventListener("scroll", onScroll, true); }
  };
  const onScroll = (event: Event): void => {
    if (!active) return;
    const path = event.composedPath();
    if (path.includes(menuEl)) return;
    if (getExtraInsideElements) for (const extra of getExtraInsideElements()) if (extra && path.includes(extra)) return;
    cleanup();
    onDismiss();
  };
  for (const t of targets) { t.addEventListener("wheel", onScroll, { capture: true, passive: true }); t.addEventListener("scroll", onScroll, { capture: true, passive: true }); }
  return cleanup;
}
