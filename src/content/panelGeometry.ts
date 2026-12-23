import {
  PANEL_DRAG_MARGIN, animatePanelMomentum, animateSpringTransform, calculateVelocity,
  readCurrentTransformOffset, resolveDragBounds, rubberbandClamp, stopPanelAnimation
} from "./springAnimations";
import { clamp, prefersReducedMotion } from "./panelDom";

export interface PanelGeometryOptions { element: HTMLElement; root: ShadowRoot; onPersist: () => void; onResize?: () => void; }
interface PointerGestureState { pointerId: number; captureTarget: HTMLElement; startX: number; startY: number; }
interface DragState extends PointerGestureState {
  left: number; top: number; nextLeft: number; nextTop: number; rawLeft: number; rawTop: number;
  moved: boolean; history: Array<{ x: number; y: number; time: number }>; panelWidth: number; panelHeight: number; reducedMotion: boolean;
}
type ResizeEdge = "left" | "right" | "bottom";
interface ResizeState extends PointerGestureState { edge: ResizeEdge; startWidth: number; startHeight: number; startLeft: number; }

const DRAG_IGNORE_SELECTOR = "button, select, label, input, textarea, a, summary, [role='button'], [role='option'], [role='switch']";
const STOP_EVENTS = ["pointerup", "pointercancel", "blur"] as const;

export class PanelGeometryController {
  private readonly element: HTMLElement;
  private readonly root: ShadowRoot;
  private readonly onPersist: () => void;
  private readonly onResize?: () => void;
  private dragging?: DragState;
  private resizing?: ResizeState;
  private userResizedHeight = false;
  private cachedRect?: DOMRect;
  private cachedRectAt = 0;
  private lastCursor = "";

  constructor(options: PanelGeometryOptions) {
    this.element = options.element;
    this.root = options.root;
    this.onPersist = options.onPersist;
    this.onResize = options.onResize;
  }

  get userResizedPanelHeight(): boolean { return this.userResizedHeight; }

  startDrag(event: Event): void {
    const pointer = event as PointerEvent;
    if (this.dragging || this.resizing || (pointer.target as HTMLElement).closest(DRAG_IGNORE_SELECTOR)) return;
    this.cachedRect = undefined;
    const captureTarget = pointer.currentTarget instanceof HTMLElement ? pointer.currentTarget
      : pointer.target instanceof HTMLElement ? pointer.target : this.element;
    const { offsetLeft: left, offsetTop: top } = this.element;
    this.dragging = {
      pointerId: typeof pointer.pointerId === "number" ? pointer.pointerId : 0, captureTarget,
      startX: pointer.clientX, startY: pointer.clientY, left, top, nextLeft: left, nextTop: top, rawLeft: left, rawTop: top,
      moved: false, history: [{ x: pointer.clientX, y: pointer.clientY, time: performance.now() }],
      panelWidth: this.element.offsetWidth || 400, panelHeight: this.element.offsetHeight || 600, reducedMotion: prefersReducedMotion()
    };
    this.element.style.willChange = "transform";
    this.root.querySelector(".panel")?.classList.add("is-dragging");
    this.toggleGesture(this.dragging, this.handleDrag, this.stopDrag, true);
  }

  private dragBounds(d: DragState) {
    return { x: resolveDragBounds(window.innerWidth, d.panelWidth), y: resolveDragBounds(window.innerHeight, d.panelHeight) };
  }

  private commitPosition(left: number, top: number): void {
    const s = this.element.style;
    s.left = `${left}px`; s.top = `${top}px`; s.right = "auto"; s.transform = "";
  }

  private readonly handleDrag = (event: PointerEvent): void => {
    const d = this.dragging;
    if (!d || !matchesPointer(event, d.pointerId)) return;
    const rawLeft = d.left + event.clientX - d.startX, rawTop = d.top + event.clientY - d.startY;
    const { x, y } = this.dragBounds(d);
    const nextLeft = d.reducedMotion ? clamp(rawLeft, x.min, x.max) : rubberbandClamp(rawLeft, x.min, x.max, x.max - x.min);
    const nextTop = d.reducedMotion ? clamp(rawTop, y.min, y.max) : rubberbandClamp(rawTop, y.min, y.max, y.max - y.min);
    d.rawLeft = rawLeft; d.rawTop = rawTop; d.nextLeft = nextLeft; d.nextTop = nextTop;
    d.moved = d.moved || nextLeft !== d.left || nextTop !== d.top;
    this.element.style.transform = `translate3d(${nextLeft - d.left}px, ${nextTop - d.top}px, 0)`;
    const now = performance.now();
    d.history.push({ x: event.clientX, y: event.clientY, time: now });
    while (d.history.length > 5 || (d.history.length > 1 && now - d.history[0].time > 100)) d.history.shift();
  };

  private readonly stopDrag = (event?: Event): void => {
    const d = this.dragging;
    if (!d || !matchesPointer(event, d.pointerId)) return;
    this.toggleGesture(d, this.handleDrag, this.stopDrag, false);
    this.element.style.willChange = "";
    this.root.querySelector(".panel")?.classList.remove("is-dragging");
    if (d.moved) {
      const { vx, vy } = calculateVelocity(d.history);
      const { x, y } = this.dragBounds(d);
      const over = d.rawLeft < x.min || d.rawLeft > x.max || d.rawTop < y.min || d.rawTop > y.max;
      if (over) {
        stopPanelAnimation(this.element);
        const tl = clamp(d.nextLeft, x.min, x.max), tt = clamp(d.nextTop, y.min, y.max);
        if (d.reducedMotion) {
          this.commitPosition(tl, tt); this.onPersist();
        } else {
          this.commitPosition(d.nextLeft, d.nextTop);
          const snap = (l: number, t: number) => requestAnimationFrame(() => {
            this.commitPosition(l, t); this.element.style.willChange = ""; this.cachedRect = undefined; this.onPersist();
          });
          animateSpringTransform(this.element, { x: 0, y: 0, scale: 1 }, { x: tl - d.nextLeft, y: tt - d.nextTop, scale: 1 }, { duration: 0.35 }).finished.then(
            () => snap(tl, tt),
            () => { const off = readCurrentTransformOffset(this.element); snap(d.nextLeft + off.x, d.nextTop + off.y); }
          );
        }
      } else if (Math.abs(vx) > 50 || Math.abs(vy) > 50) {
        this.commitPosition(d.nextLeft, d.nextTop);
        animatePanelMomentum(this.element, d.nextLeft, d.nextTop, vx, vy, d.panelWidth, d.panelHeight, () => {
          this.element.style.willChange = ""; this.cachedRect = undefined; this.onPersist();
        }, d.reducedMotion);
      } else {
        this.commitPosition(d.nextLeft, d.nextTop); this.onPersist();
      }
    } else {
      this.element.style.transform = "";
    }
    this.dragging = undefined;
    this.cachedRect = undefined;
  };

  updateResizeCursor(event: PointerEvent): void {
    if (this.dragging || this.resizing) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const c = this.cachedRect;
    if (c && now - this.cachedRectAt < 100 && (event.clientX < c.left - 24 || event.clientX > c.right + 24 || event.clientY < c.top - 24 || event.clientY > c.bottom + 24)) {
      this.setCursor(""); return;
    }
    const rect = this.element.getBoundingClientRect();
    this.cachedRect = rect; this.cachedRectAt = now;
    const edge = resolveResizeEdge(rect, event.clientX, event.clientY);
    this.setCursor(edge === "left" || edge === "right" ? "ew-resize" : edge === "bottom" ? "ns-resize" : "");
  }

  private setCursor(next: string): void {
    if (next === this.lastCursor && this.element.style.cursor === next) return;
    this.lastCursor = next; this.element.style.cursor = next;
  }

  startResize(event: PointerEvent): void {
    if (this.dragging || this.resizing) return;
    const rect = this.element.getBoundingClientRect();
    this.cachedRect = rect;
    const edge = resolveResizeEdge(rect, event.clientX, event.clientY);
    if (!edge) return;
    event.preventDefault(); event.stopPropagation();
    this.resizing = {
      pointerId: typeof event.pointerId === "number" ? event.pointerId : 0, captureTarget: this.element,
      edge, startX: event.clientX, startY: event.clientY, startWidth: rect.width, startHeight: rect.height, startLeft: rect.left
    };
    this.toggleGesture(this.resizing, this.handleResize, this.stopResize, true);
  }

  private readonly handleResize = (event: PointerEvent): void => {
    const r = this.resizing;
    if (!r || !matchesPointer(event, r.pointerId)) return;
    const dx = event.clientX - r.startX, dy = event.clientY - r.startY;
    if (r.edge === "left") {
      const rightEdge = r.startLeft + r.startWidth;
      const newLeft = Math.max(PANEL_DRAG_MARGIN, rightEdge - clamp(r.startWidth - dx, 300, 600));
      this.element.style.width = `${clamp(rightEdge - newLeft, 300, 600)}px`;
      this.element.style.left = `${newLeft}px`;
      this.element.style.right = "auto";
    } else if (r.edge === "right") {
      this.element.style.width = `${clamp(r.startWidth + dx, 300, 600)}px`;
    } else {
      const maxH = Math.max(120, window.innerHeight - 40);
      this.element.style.height = `${clamp(r.startHeight + dy, Math.min(400, maxH), maxH)}px`;
      this.userResizedHeight = true;
    }
    this.onResize?.();
  };

  private readonly stopResize = (event?: Event): void => {
    const r = this.resizing;
    if (!r || !matchesPointer(event, r.pointerId)) return;
    this.toggleGesture(r, this.handleResize, this.stopResize, false);
    this.resizing = undefined; this.cachedRect = undefined; this.setCursor("");
    this.root.querySelector(".panel")?.classList.remove("resize-right");
    this.onResize?.();
  };

  private toggleGesture(state: PointerGestureState, onMove: (e: PointerEvent) => void, onStop: (e?: Event) => void, bind: boolean): void {
    const winOp = bind ? "addEventListener" : "removeEventListener";
    if (bind) { try { state.captureTarget.setPointerCapture?.(state.pointerId); } catch { /* detached */ } }
    window[winOp]("pointermove", onMove as EventListener);
    for (const ev of STOP_EVENTS) window[winOp](ev, onStop);
    state.captureTarget[winOp]("lostpointercapture", onStop);
    if (!bind) { try { state.captureTarget.releasePointerCapture?.(state.pointerId); } catch { /* released */ } }
  }
}

function matchesPointer(event: Event | undefined, pointerId: number): boolean {
  const id = (event as PointerEvent | undefined)?.pointerId;
  return !event || typeof id !== "number" || id === pointerId;
}

function resolveResizeEdge(rect: DOMRect, clientX: number, clientY: number): ResizeEdge | undefined {
  const x = clientX - rect.left, y = clientY - rect.top;
  const inY = y >= 0 && y <= rect.height + 6;
  if (inY && x >= -6 && x <= 12) return "left";
  if (inY && x >= rect.width - 24 && x <= rect.width + 6) return "right";
  if (x >= 0 && x <= rect.width && y >= rect.height - 12 && y <= rect.height + 6) return "bottom";
  return undefined;
}
