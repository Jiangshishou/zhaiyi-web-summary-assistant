interface Point { x: number; y: number; }
interface CascadeSubmenuBounds { left: number; right: number; top: number; bottom: number; }
interface CascadeMenuOptions { openDelayMs?: number; switchDelayMs?: number; graceMs?: number; onActivate: (providerId: string) => void; onClose: () => void; }
export interface CascadeMenuController {
  pointerEnterProvider(providerId: string, point?: Point, pointerType?: string): void;
  pointerMove(point: Point): void;
  setSubmenuBounds(bounds: CascadeSubmenuBounds | null): void;
  pointerEnterSubmenu(): void;
  pointerLeave(): void;
  close(): void;
  destroy(): void;
}

const cross = (a: Point, b: Point, p: Point): number => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

export function isPointInSafeTriangle(point: Point, apex: Point, targetTop: Point, targetBottom: Point): boolean {
  if (
    point.x < Math.min(apex.x, targetTop.x, targetBottom.x) - 0.5 || point.x > Math.max(apex.x, targetTop.x, targetBottom.x) + 0.5 ||
    point.y < Math.min(apex.y, targetTop.y, targetBottom.y) - 0.5 || point.y > Math.max(apex.y, targetTop.y, targetBottom.y) + 0.5 ||
    !(Math.abs(cross(apex, targetTop, targetBottom)) >= 0.001)
  ) return false;
  const v = [[apex, targetTop], [targetTop, targetBottom], [targetBottom, apex]].map(([a, b]) => cross(a, b, point) / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)));
  return v.every((d) => d >= -0.5) || v.every((d) => d <= 0.5);
}

export function createCascadeMenuController({ openDelayMs = 220, switchDelayMs = 360, graceMs = 1200, onActivate, onClose }: CascadeMenuOptions): CascadeMenuController {
  let active: string | null = null, pending: string | null = null, previous: Point | null = null, current: Point | null = null, apex: Point | null = null;
  let bounds: CascadeSubmenuBounds | null = null, protectedUntil = 0, destroyed = false;
  let activationTimer: ReturnType<typeof setTimeout> | undefined, closeTimer: ReturnType<typeof setTimeout> | undefined;

  const cancelAct = () => { clearTimeout(activationTimer); activationTimer = undefined; pending = null; };
  const cancelClose = () => { clearTimeout(closeTimer); closeTimer = undefined; };
  const inTriangle = () => {
    if (!apex || !current || !bounds || Date.now() >= protectedUntil) return false;
    const x = apex.x <= bounds.left ? bounds.left : bounds.right;
    return isPointInSafeTriangle(current, apex, { x, y: bounds.top }, { x, y: bounds.bottom });
  };
  const activatePending = () => {
    activationTimer = undefined;
    if (destroyed || pending === null) return;
    if (inTriangle()) { activationTimer = setTimeout(activatePending, Math.min(80, protectedUntil - Date.now())); return; }
    active = pending; pending = null; apex = null; protectedUntil = 0; onActivate(active);
  };
  const close = () => {
    cancelAct(); cancelClose();
    const wasOpen = active !== null;
    active = apex = previous = current = bounds = null; protectedUntil = 0;
    if (!destroyed && wasOpen) onClose();
  };
  const pointerMove = (point: Point) => {
    if (destroyed) return;
    previous = current; current = { ...point };
    if (active !== null && !apex && protectedUntil === 0 && previous && bounds) { apex = previous; protectedUntil = Date.now() + Math.max(0, graceMs); }
    if (apex && !inTriangle()) apex = null;
  };
  return {
    pointerEnterProvider(providerId, point, pointerType = "mouse") {
      if (destroyed) return;
      cancelClose(); if (point) pointerMove(point);
      if (pending === providerId) return;
      cancelAct();
      if (active === providerId) return;
      pending = providerId;
      if (pointerType === "touch") { apex = null; activatePending(); }
      else activationTimer = setTimeout(activatePending, Math.max(0, active === null ? openDelayMs : switchDelayMs));
    },
    pointerMove,
    setSubmenuBounds(next) { if (!destroyed) { bounds = next ? { ...next } : null; apex = null; protectedUntil = 0; } },
    pointerEnterSubmenu() { if (!destroyed) { cancelAct(); cancelClose(); apex = null; protectedUntil = 0; } },
    pointerLeave() { if (!destroyed) { cancelAct(); cancelClose(); closeTimer = setTimeout(close, Math.max(0, inTriangle() ? protectedUntil - Date.now() : switchDelayMs)); } },
    close,
    destroy() { destroyed = true; close(); }
  };
}
