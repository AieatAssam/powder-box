// The picture on the page: fitting it to its frame, zooming and panning, and mapping pointers to cells.
import { GRID_H, GRID_W } from './types';

export interface Cell { x: number; y: number }
interface Point { x: number; y: number }

const MAX_ZOOM = 6;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class View {
  /** CSS pixels per cell before zoom. */
  scale = 1;
  zoom = 1;
  private tx = 0;
  private ty = 0;
  private pinch: { dist: number; mid: Point; zoom: number; tx: number; ty: number } | null = null;

  constructor(
    private wrap: HTMLElement, private stage: HTMLElement, private canvas: HTMLCanvasElement,
    private onChange: () => void,
  ) {}

  fit(): void {
    const dpr = window.devicePixelRatio || 1;
    let k = Math.max(1, Math.min(this.wrap.clientWidth * dpr / GRID_W, this.wrap.clientHeight * dpr / GRID_H));
    // Whole device pixels per cell keep cells even and the picture free of shimmer. On a dense phone screen a cell
    // that is one device pixel off cannot be seen, and the extra size is worth more.
    if (dpr < 2 || k < 3) k = Math.floor(k);
    this.scale = k / dpr;
    this.stage.style.width = `${this.scale * GRID_W}px`;
    this.stage.style.height = `${this.scale * GRID_H}px`;
    this.apply();
  }

  cellAt(e: { clientX: number; clientY: number }): Cell {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: clamp(Math.floor(((e.clientX - r.left) / r.width) * GRID_W), 0, GRID_W - 1),
      y: clamp(Math.floor(((e.clientY - r.top) / r.height) * GRID_H), 0, GRID_H - 1),
    };
  }

  startPinch(a: Point, b: Point): void {
    this.pinch = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: mid(a, b), zoom: this.zoom, tx: this.tx, ty: this.ty };
  }

  movePinch(a: Point, b: Point): void {
    const p = this.pinch;
    if (!p) return;
    const o = this.origin(), m = mid(a, b);
    this.zoom = clamp((p.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / p.dist, 1, MAX_ZOOM);
    // The point that was between the fingers stays between the fingers.
    const f = this.zoom / p.zoom;
    this.tx = m.x - o.x - (p.mid.x - o.x - p.tx) * f;
    this.ty = m.y - o.y - (p.mid.y - o.y - p.ty) * f;
    this.apply();
  }

  endPinch(): void { this.pinch = null; }

  zoomBy(factor: number, at: Point): void {
    const o = this.origin(), z = clamp(this.zoom * factor, 1, MAX_ZOOM), f = z / this.zoom;
    this.tx = at.x - o.x - (at.x - o.x - this.tx) * f;
    this.ty = at.y - o.y - (at.y - o.y - this.ty) * f;
    this.zoom = z;
    this.apply();
  }

  reset(): void { this.zoom = 1; this.apply(); }

  /** Top left corner of the stage as it would be without zoom, in client pixels. */
  private origin(): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left - this.tx, y: r.top - this.ty };
  }

  private apply(): void {
    const w = this.scale * GRID_W, h = this.scale * GRID_H;
    this.tx = clamp(this.tx, w - w * this.zoom, 0);
    this.ty = clamp(this.ty, h - h * this.zoom, 0);
    this.stage.style.transform = this.zoom === 1 ? '' : `translate(${this.tx}px, ${this.ty}px) scale(${this.zoom})`;
    this.onChange();
  }
}

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
