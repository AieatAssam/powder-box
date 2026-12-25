// Matter in flight. A blast or a hard splash lifts cells off the grid; each one flies an arc and settles back where it lands.
import { KIND } from './types';

const MAX = 3000;
const G = 0.11;
const K_GAS = 3;

export interface Grid {
  readonly w: number;
  readonly h: number;
  grid: Uint8Array;
  life: Uint8Array;
  gravity: 1 | -1;
}

export class Debris {
  n = 0;
  readonly x = new Float32Array(MAX);
  readonly y = new Float32Array(MAX);
  readonly el = new Uint8Array(MAX);
  readonly life = new Uint8Array(MAX);
  private vx = new Float32Array(MAX);
  private vy = new Float32Array(MAX);
  private age = new Uint16Array(MAX);

  constructor(private world: Grid) {}

  clear(): void { this.n = 0; }

  /** False when the air is full; the caller then deals with the cell itself. */
  add(x: number, y: number, vx: number, vy: number, e: number, life: number): boolean {
    if (this.n >= MAX) return false;
    const k = this.n++;
    this.x[k] = x + 0.5; this.y[k] = y + 0.5; this.vx[k] = vx; this.vy[k] = vy;
    this.el[k] = e; this.life[k] = life; this.age[k] = 0;
    return true;
  }

  step(): void {
    const { w, h, grid, gravity } = this.world;
    for (let k = this.n - 1; k >= 0; k--) {
      this.vy[k] += G * gravity;
      this.vx[k] *= 0.992;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(this.vx[k]), Math.abs(this.vy[k]))));
      const sx = this.vx[k] / steps, sy = this.vy[k] / steps;
      let landed = ++this.age[k] > 900;
      for (let s = 0; s < steps && !landed; s++) {
        const nx = this.x[k] + sx, ny = this.y[k] + sy;
        if (nx < 0 || nx >= w) { this.vx[k] *= -0.4; break; }
        const iy = Math.floor(ny);
        if (gravity === 1 ? iy >= h : iy < 0) { landed = true; break; }
        // Above the top of the picture (or below it, when gravity points up) it just keeps flying.
        if (iy >= 0 && iy < h) {
          const n = grid[iy * w + Math.floor(nx)];
          if (n !== 0 && KIND[n] !== K_GAS) { landed = true; break; }
        }
        this.x[k] = nx; this.y[k] = ny;
      }
      if (landed) {
        const j = this.rest(grid, k);
        if (j >= 0) { grid[j] = this.el[k]; this.world.life[j] = this.life[k]; }
        this.drop(k);
      }
    }
  }

  count(e: number): number {
    let c = 0;
    for (let k = 0; k < this.n; k++) if (this.el[k] === e) c++;
    return c;
  }

  /** Write everything in flight into a copy of the world, so a save never loses matter. */
  settleInto(grid: Uint8Array, life: Uint8Array): void {
    for (let k = 0; k < this.n; k++) {
      const j = this.rest(grid, k);
      if (j >= 0) { grid[j] = this.el[k]; life[j] = this.life[k]; }
    }
  }

  /** The free cell nearest to where particle k is, looking against gravity first. -1 if it is buried deep. */
  private rest(grid: Uint8Array, k: number): number {
    const { w, h, gravity } = this.world;
    const x = Math.min(w - 1, Math.max(0, Math.floor(this.x[k]))), y = Math.min(h - 1, Math.max(0, Math.floor(this.y[k])));
    for (let s = 0; s < 24; s++) {
      const yy = y - s * gravity;
      if (yy < 0 || yy >= h) break;
      for (let d = 0; d <= Math.min(s, 6); d++) for (const xx of [x - d, x + d]) {
        if (xx >= 0 && xx < w && grid[yy * w + xx] === 0) return yy * w + xx;
      }
    }
    return -1;
  }

  private drop(k: number): void {
    const l = --this.n;
    this.x[k] = this.x[l]; this.y[k] = this.y[l]; this.vx[k] = this.vx[l]; this.vy[k] = this.vy[l];
    this.el[k] = this.el[l]; this.life[k] = this.life[l]; this.age[k] = this.age[l];
  }
}
