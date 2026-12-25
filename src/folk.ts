// Little people. They are not cells: each one stands on the grid, walks until something stops it, climbs small steps,
// swims, and comes to harm the way you would expect. One column wide and five cells tall for collisions.
import { Element, KIND } from './types';
import type { Grid } from './debris';

const K_POWDER = 1, K_LIQUID = 2, K_SOLID = 4;
const E_FIRE = Element.FIRE as number, E_LAVA = Element.LAVA as number, E_ACID = Element.ACID as number;
const E_WOOD = Element.WOOD as number, E_PLANT = Element.PLANT as number, E_THERMITE = Element.THERMITE as number;
export const TALL = 5;
const CLIMB = 3;
const SCRAMBLE = 7; // up a heap of sand or rubble
const PACE = 4; // ticks per step
const DEADLY_FALL = 48;
const BREATH = 300;
const HEALTH = 24;

export interface Person {
  x: number; y: number; // feet
  dir: 1 | -1;
  fell: number; breath: number; hp: number; stuck: number;
  shirt: number;
  /** Strolls about and shies away from danger, instead of marching on. */
  local: boolean;
}

const SHIRTS = [[235, 88, 72], [250, 196, 60], [90, 200, 130], [96, 170, 250], [226, 120, 220], [240, 240, 240]];

export class Folk {
  list: Person[] = [];
  lost = 0;
  /** Harm is multiplied by this. */
  toughness = 1;
  private t = 0;

  constructor(private world: Grid) {}

  clear(): void { this.list = []; this.lost = 0; this.t = 0; }
  heal(): void { for (const p of this.list) { p.hp = HEALTH; p.breath = 0; } }
  /** Room for a person to stand at x with their feet at y. */
  free(x: number, y: number): boolean { return this.fits(x, y); }

  add(x: number, y: number, dir: 1 | -1, local = false): void {
    this.list.push({ x, y, dir, fell: 0, breath: 0, hp: HEALTH, stuck: 0, shirt: (this.list.length + this.lost) % SHIRTS.length, local });
  }

  private at(x: number, y: number): number {
    const { w, h, grid } = this.world;
    return x < 0 || x >= w || y >= h ? Element.WALL : y < 0 ? 0 : grid[y * w + x];
  }

  /** Firm enough to stop a person. They push through leaves. */
  private firm(x: number, y: number): boolean {
    const e = this.at(x, y), k = KIND[e];
    return (k === K_SOLID && e !== E_PLANT) || k === K_POWDER;
  }

  private fits(x: number, y: number): boolean {
    for (let k = 0; k < TALL; k++) if (this.firm(x, y - k)) return false;
    return true;
  }

  private harm(x: number, y: number): number {
    const { w, h } = this.world;
    const e = this.at(x, y);
    if (e === E_LAVA) return 8;
    if (e === E_FIRE || e === E_ACID) return 2;
    if ((e === E_WOOD || e === E_THERMITE) && x >= 0 && x < w && y >= 0 && y < h && this.world.life[y * w + x] > 0) return 1;
    return 0;
  }

  /** Everyone within the blast is gone. */
  blast(x: number, y: number, r: number): void {
    this.list = this.list.filter((p) => {
      const gone = Math.hypot(p.x - x, p.y - 2 - y) <= r;
      if (gone) this.lost++;
      return !gone;
    });
  }

  step(): void {
    this.t++;
    this.list = this.list.filter((p) => {
      const ok = this.live(p);
      if (!ok) this.lost++;
      return ok;
    });
  }

  private live(p: Person): boolean {
    let hurt = this.harm(p.x, p.y + 1);
    for (let k = 0; k < TALL; k++) hurt = Math.max(hurt, this.harm(p.x, p.y - k));
    p.hp = hurt ? p.hp - hurt * this.toughness : Math.min(HEALTH, p.hp + 0.25);
    if (p.hp <= 0) return false;

    // Something fell on them, or the ground rose: climb out if there is room above.
    if (!this.fits(p.x, p.y)) {
      p.stuck++;
      if (p.local && (p.hp -= 0.4) <= 0) return false; // crushed
      if (this.fits(p.x, p.y - 1)) { p.y--; p.stuck = 0; }
      else if (!this.firm(p.x, p.y - TALL) && this.firm(p.x, p.y)) p.y--;
      return p.stuck < 150;
    }
    p.stuck = 0;

    const wet = KIND[this.at(p.x, p.y - 2)] === K_LIQUID;
    if (KIND[this.at(p.x, p.y - TALL + 1)] === K_LIQUID) { if (++p.breath > BREATH) return false; } else p.breath = 0;
    if (wet) {
      // Swim: bob up until the shoulders are out.
      p.fell = 0;
      if (this.t % 2 === 0 && KIND[this.at(p.x, p.y - 3)] === K_LIQUID && this.fits(p.x, p.y - 1)) p.y--;
    } else if (!this.firm(p.x, p.y + 1) && KIND[this.at(p.x, p.y - 1)] !== K_LIQUID) {
      const n = p.fell > 8 ? 2 : 1;
      for (let k = 0; k < n && !this.firm(p.x, p.y + 1); k++) { p.y++; p.fell++; }
      return true;
    }
    if (p.fell > DEADLY_FALL) return false;
    p.fell = 0;
    if (this.t % (wet ? PACE * 2 : PACE) !== 0) return true;
    if (p.local && !hurt) {
      const whim = Math.imul(this.t + p.x * 7 + p.shirt * 977, 0x9e3779b1) >>> 24;
      if (this.danger(p)) p.dir = p.dir === 1 ? -1 : 1;
      else if (whim < 3) p.dir = p.dir === 1 ? -1 : 1;
      else if (whim < 150) return true; // stands about
    }
    const loose = KIND[this.at(p.x + p.dir, p.y)] === K_POWDER;
    for (let up = 0; up <= (loose ? SCRAMBLE : CLIMB); up++) {
      if (this.fits(p.x + p.dir, p.y - up)) { p.x += p.dir; p.y -= up; return true; }
    }
    p.dir = p.dir === 1 ? -1 : 1;
    return true;
  }

  /** Something nasty, or a long drop, in the next few steps. */
  private danger(p: Person): boolean {
    for (let a = 1; a <= 4; a++) for (let k = -1; k < TALL; k++) if (this.harm(p.x + p.dir * a, p.y - k)) return true;
    for (let d = 1; d <= 9; d++) if (this.firm(p.x + p.dir * 2, p.y + d) || this.firm(p.x + p.dir * 2, p.y)) return false;
    return true;
  }

  draw(px: Uint32Array): void {
    const { w, h } = this.world;
    const dot = (x: number, y: number, r: number, g: number, b: number): void => {
      if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = 0xff000000 | (b << 16) | (g << 8) | r;
    };
    for (const p of this.list) {
      const s = SHIRTS[p.shirt], stride = p.fell === 0 && ((p.x + p.y) & 1) === 0;
      dot(p.x, p.y - 4, 250, 214, 178);
      dot(p.x + p.dir, p.y - 4, 250, 214, 178);
      dot(p.x, p.y - 5, 74, 48, 40);
      for (const y of [p.y - 3, p.y - 2]) { dot(p.x, y, s[0], s[1], s[2]); dot(p.x + p.dir, y, s[0] * 0.8 | 0, s[1] * 0.8 | 0, s[2] * 0.8 | 0); }
      if (p.fell > 3) { dot(p.x - 1, p.y - 4, s[0], s[1], s[2]); dot(p.x + 1, p.y - 4, s[0], s[1], s[2]); }
      dot(p.x + (stride ? -1 : 0), p.y, 60, 66, 100);
      dot(p.x + (stride ? 1 : p.dir), p.y, 60, 66, 100);
      dot(p.x, p.y - 1, 60, 66, 100);
      dot(p.x + p.dir, p.y - 1, 60, 66, 100);
    }
  }
}
