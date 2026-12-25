// Structures that lose their support. When a blast, a fire or acid eats away part of something solid, whatever it was
// holding up is cut out as one piece and falls together. Only damage starts this: a platform drawn in mid air stays put.
import { Element, KIND } from './types';
import type { Grid } from './debris';

const K_POWDER = 1, K_LIQUID = 2, K_SOLID = 4;
const E_WALL = Element.WALL as number, E_CLONE = Element.CLONE as number, E_VOID = Element.VOID as number;
const E_WOOD = Element.WOOD as number, E_ICE = Element.ICE as number, E_PLANT = Element.PLANT as number, E_TERMITE = Element.TERMITE as number;
/** Larger pieces count as part of the landscape. */
const MAX_CELLS = 7000;
const MAX_SEEDS = 600;
/** A piece that has come to rest is watched this long, in case its perch gives way or its pool drains. */
const WATCH = 600;

interface Chunk { cells: number[]; v: number; fell: number; idle: number; light: boolean }

export interface Landing { cells: number[]; speed: number }

export class Chunks {
  private seeds: number[] = [];
  private list: Chunk[] = [];
  private mark: Int32Array;
  private gen = 0;

  constructor(private world: Grid) { this.mark = new Int32Array(world.w * world.h); }

  clear(): void { this.seeds.length = 0; this.list.length = 0; }
  get falling(): number { return this.list.filter((c) => c.v > 0).length; }

  /** Something solid just disappeared from cell j. */
  loosen(j: number): void { if (this.seeds.length < MAX_SEEDS) this.seeds.push(j); }

  /** Cut loose anything that hung on the damaged cells. Returns how many new pieces began to fall. */
  detach(): number {
    if (this.seeds.length === 0) return 0;
    const { w, h, grid } = this.world, mark = this.mark;
    const base = this.gen;
    const anchored = new Set<number>();
    let made = 0;
    for (const s of this.seeds) {
      const sx = s % w, sy = (s / w) | 0;
      for (let k = 0; k < 9; k++) {
        const x = sx + (k % 3) - 1, y = sy + ((k / 3) | 0) - 1;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const from = y * w + x;
        if (KIND[grid[from]] !== K_SOLID || mark[from] > base) continue;
        const id = ++this.gen;
        const cells = [from];
        mark[from] = id;
        let held = false;
        for (let q = 0; q < cells.length && !held; q++) {
          const j = cells[q], e = grid[j], cx = j % w, cy = (j / w) | 0;
          if (e === E_WALL || e === E_CLONE || e === E_VOID || cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1) { held = true; break; }
          for (const n of [j - 1, j + 1, j - w, j + w]) {
            if (KIND[grid[n]] !== K_SOLID) continue;
            const m = mark[n];
            if (m === id) continue;
            if (m > base) { if (anchored.has(m)) { held = true; break; } continue; }
            mark[n] = id;
            cells.push(n);
          }
          if (cells.length > MAX_CELLS) held = true;
        }
        if (held) { anchored.add(id); continue; }
        // A piece already on its way down may just have been broken up: the new, smaller piece replaces it.
        this.list = this.list.filter((c) => !c.cells.some((j) => mark[j] === id));
        let light = 0;
        for (const j of cells) if (grid[j] === E_WOOD || grid[j] === E_ICE || grid[j] === E_PLANT) light++;
        this.list.push({ cells, v: 0, fell: 0, idle: 0, light: light * 2 > cells.length });
        made++;
      }
    }
    this.seeds.length = 0;
    return made;
  }

  /** Move every loose piece. `swap(i, j)` exchanges two cells; `land` hears about each impact. */
  step(swap: (i: number, j: number) => void, land: (l: Landing) => void): void {
    const { w, h, grid, gravity } = this.world;
    for (let c = this.list.length - 1; c >= 0; c--) {
      const p = this.list[c];
      if (p.v === 0 && p.idle > 0 && p.idle % 8 !== 0) { p.idle++; continue; }
      p.cells = p.cells.filter((j) => KIND[grid[j]] === K_SOLID);
      if (p.cells.length === 0 || p.idle > WATCH) { this.list.splice(c, 1); continue; }
      const id = ++this.gen;
      for (const j of p.cells) this.mark[j] = id;
      // Nearest to the floor first, so whatever is under the piece bubbles up through it to the top.
      p.cells.sort((a, b) => (b - a) * gravity);
      p.v = Math.min(3, p.v + 0.12);
      let moved = 0;
      for (const steps = Math.max(1, Math.floor(p.v)); moved < steps; moved++) {
        let blocked = false, wet = 0, under = 0, riders = false;
        for (const j of p.cells) {
          const y = ((j / w) | 0) + gravity;
          if (y < 0 || y >= h) { blocked = true; break; }
          const b = j + gravity * w;
          if (this.mark[b] === id) continue;
          if (grid[b] === E_TERMITE) { under++; continue; } // the ones that ate the legs do not hold it up
          under++;
          const k = KIND[grid[b]];
          if (k === K_POWDER) {
            // Rubble lying on a ledge of this same piece rides along; otherwise the two would hold each other up.
            let q = b;
            while (q >= 0 && q < grid.length && KIND[grid[q]] === K_POWDER && this.mark[q] !== id) q += gravity * w;
            if (this.mark[q] === id) { for (let r = b; r !== q; r += gravity * w) { this.mark[r] = id; p.cells.push(r); } riders = true; continue; }
          }
          if (k === K_SOLID || k === K_POWDER) { blocked = true; break; }
          if (k === K_LIQUID) wet++;
        }
        if (blocked || (p.light && wet * 3 > under)) break; // wood and ice float
        if (riders) p.cells.sort((a, b) => (b - a) * gravity);
        for (let q = 0; q < p.cells.length; q++) {
          const j = p.cells[q], b = j + gravity * w;
          swap(j, b);
          this.mark[j] = 0;
          this.mark[b] = id;
          p.cells[q] = b;
        }
        if (wet > 0 && p.v > 1) p.v = 1;
      }
      if (moved > 0) { p.fell += moved; p.idle = 0; continue; }
      if (p.fell > 2) land({ cells: p.cells, speed: p.v });
      p.fell = 0;
      p.v = 0;
      p.idle++;
    }
  }
}
