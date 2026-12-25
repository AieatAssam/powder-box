// Pure falling-sand engine. No DOM or worker APIs; all randomness goes through the injected rng.
import { Chunks } from './chunks';
import { Debris } from './debris';
import { Light } from './light';
import { paintSky, type SkyName } from './sky';
import { KIND, DENSITY, MATERIALS, GRID_W, GRID_H, ELEMENT_COUNT, SAVE_MAGIC, SAVE_HEADER_BYTES, REACTION_COUNT, R as Re, type Effects } from './types';

// Local copies of the Element and Kind const enums (ids are a save-format contract, see types.ts).
// Reading an imported const enum or table costs about 9x a local in the hot loops under the
// vitest transform, so the engine uses these. Keep them in sync with types.ts.
const E_EMPTY = 0, E_SAND = 1, E_WATER = 2, E_FIRE = 3, E_WALL = 4, E_WOOD = 5, E_OIL = 6, E_PLANT = 7,
  E_LAVA = 8, E_STEAM = 9, E_SMOKE = 10, E_ACID = 11, E_GLASS = 12, E_STONE = 13, E_ICE = 14, E_SNOW = 15,
  E_GUNPOWDER = 16, E_GAS = 17, E_ASH = 18, E_SEED = 19, E_FIREWORK = 20, E_SPARK = 21, E_CLONE = 22, E_VOID = 23, E_TNT = 24, E_FISH = 25,
  E_GRAVEL = 26, E_METAL = 27, E_BATTERY = 28, E_CEMENT = 29, E_CRYO = 30, E_THERMITE = 31, E_TERMITE = 32;
const K_EMPTY = 0, K_POWDER = 1, K_LIQUID = 2, K_GAS = 3, K_SOLID = 4, K_ENERGY = 5;
const KD = KIND, DEN = DENSITY;

// Neighbour offsets: first 4 are orthogonal, last 4 diagonal.
const SX = Int8Array.from([-1, 1, 0, 0, -1, 1, -1, 1]);
const SY = Int8Array.from([0, 0, -1, 1, -1, -1, 1, 1]);
const FLAM = Float32Array.from(MATERIALS, m => m.flammability);

const DISP = new Uint8Array(ELEMENT_COUNT); // liquid sideways dispersion
DISP[E_WATER] = 8; DISP[E_ACID] = 6; DISP[E_OIL] = 5; DISP[E_LAVA] = 1; DISP[E_CEMENT] = 2; DISP[E_CRYO] = 8;

// Terminal fall speed (cells per tick is 1 + vel/2). 0 = no acceleration (snow, ash, lava, gas, the rest).
const TERM = new Uint8Array(ELEMENT_COUNT);
TERM[E_SAND] = 6; TERM[E_GUNPOWDER] = 6; TERM[E_SEED] = 6; TERM[E_WATER] = 6; TERM[E_ACID] = 6; TERM[E_OIL] = 4;
TERM[E_GRAVEL] = 6; TERM[E_THERMITE] = 6; TERM[E_CRYO] = 6; TERM[E_CEMENT] = 3;

// Step skipping: INERT elements never act; BULK elements with the same element on all 4 sides do nothing.
const INERT = new Uint8Array(ELEMENT_COUNT);
INERT[E_WALL] = 1; INERT[E_GLASS] = 1;
const BULK = new Uint8Array(ELEMENT_COUNT);
for (const e of [E_SAND, E_WATER, E_OIL, E_ACID, E_LAVA, E_STONE, E_ICE, E_SNOW, E_ASH, E_GUNPOWDER, E_SEED, E_PLANT, E_WOOD, E_GRAVEL, E_THERMITE, E_METAL]) BULK[e] = 1;
/** Bulk elements whose state byte counts something down. */
const LIVE = new Uint8Array(ELEMENT_COUNT);
LIVE[E_WOOD] = 1; LIVE[E_PLANT] = 1; LIVE[E_METAL] = 1; LIVE[E_THERMITE] = 1;

// How much light each element gives off. Burning wood, live metal and lit thermite are handled separately.
const GLOW = new Float32Array(ELEMENT_COUNT);
GLOW[E_FIRE] = 0.3; GLOW[E_SPARK] = 0.35; GLOW[E_LAVA] = 0.12; GLOW[E_ACID] = 0.02; GLOW[E_CRYO] = 0.02;

// Neighbour-type bits for the 8-neighbourhood mask.
const B_HOT = 1, B_STEAM = 2, B_WATER = 4, B_ICE = 8, B_LAVA = 16, B_SNOW = 32, B_CRYO = 64;
const BIT = new Uint8Array(ELEMENT_COUNT);
BIT[E_FIRE] = B_HOT; BIT[E_LAVA] = B_HOT | B_LAVA; BIT[E_STEAM] = B_STEAM;
BIT[E_WATER] = B_WATER; BIT[E_ICE] = B_ICE; BIT[E_SNOW] = B_SNOW; BIT[E_CRYO] = B_CRYO;

// Colour variants: COL[(e * 4 + v) * 3 + c], NV[e] = variant count.
const COL = new Uint8Array(ELEMENT_COUNT * 12);
const NV = new Uint8Array(ELEMENT_COUNT);
for (let e = 0; e < ELEMENT_COUNT; e++) {
  const cs = MATERIALS[e].colors;
  NV[e] = Math.min(4, cs.length);
  for (let v = 0; v < NV[e]; v++) for (let c = 0; c < 3; c++) COL[(e * 4 + v) * 3 + c] = cs[v][c];
}
// Spark palette: white, gold, red, magenta, violet, cyan, green, orange.
const SPARK_PAL = Uint8Array.from([255, 255, 255, 255, 200, 60, 230, 40, 40, 230, 60, 200, 150, 80, 255, 60, 220, 255, 90, 230, 90, 255, 140, 40]);

/** Scramble the bits of a hash, so neighbouring cells get unrelated values. */
function mix(v: number): number {
  v = Math.imul(v ^ (v >>> 15), 0x2c1b3c6d);
  v = Math.imul(v ^ (v >>> 12), 0x297a2d39);
  return (v ^ (v >>> 15)) >>> 0;
}

/** One period of a sine in 64 steps. */
const WAVE = Float32Array.from({ length: 64 }, (_, k) => Math.sin((k / 64) * Math.PI * 2));
/** Ticks between battery pulses. */
const PULSE = 70;

/** Clamp a colour channel to 0..255, truncated to an integer. */
function clamp255(v: number): number { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }

/** Round and clamp to [lo, hi]. NaN maps to lo. */
function toInt(v: number, lo: number, hi: number): number {
  const n = Math.round(v);
  return n >= lo ? (n <= hi ? n : hi) : lo;
}

const quiet = (): Effects => ({ boom: 0, boomX: 0, boomY: 0, zap: 0, pop: 0, thud: 0, shatter: 0, hiss: 0, fire: 0, flow: 0 });

export class Sim {
  readonly w: number;
  readonly h: number;
  grid: Uint8Array;
  life: Uint8Array;
  gravity: 1 | -1 = 1;
  wind: -1 | 0 | 1 | 2 = 0;
  tickNum = 0;
  /** Cells the player may still place. Infinite in the sandbox. */
  ink = Infinity;
  /** Cells the player may not draw on (1 = shut). */
  mask: Uint8Array | null = null;
  onBlast: ((x: number, y: number, r: number) => void) | null = null;
  private stamp: Uint8Array; // cell was written this tick (moved into or created): skip it
  private vel: Uint8Array;   // per-cell fall speed for powders and liquids (not saved)
  private depth: Uint8Array; // render scratch: liquid cells seen so far in each column
  private cur = 1;           // stamp value for this tick, cycles 1..255 so 0 never matches
  private eff = 0;           // effective wind for this tick
  private emit = 0;          // life byte for Clone cells painted by the current stroke
  private light: Light;
  private lightRow: Float32Array;
  private sky: Uint8Array;
  private skyPx: Uint32Array; // the same backdrop as finished pixels
  private ambient = 1;
  private debris: Debris;
  private chunks: Chunks;
  /** Reactions seen since `takeSeen` was last called. */
  private seen = new Uint8Array(REACTION_COUNT);
  private fx: Effects = quiet();
  /** Cells of each element in the last rendered frame. */
  readonly census = new Uint32Array(ELEMENT_COUNT);
  private hash: Uint32Array;
  private rng: () => number;

  constructor(w = GRID_W, h = GRID_H, rng: () => number = Math.random) {
    this.w = Math.max(1, w | 0);
    this.h = Math.max(1, h | 0);
    const n = this.w * this.h;
    this.grid = new Uint8Array(n);
    this.life = new Uint8Array(n);
    this.stamp = new Uint8Array(n);
    this.vel = new Uint8Array(n);
    this.depth = new Uint8Array(this.w);
    this.light = new Light(this.w, this.h);
    this.debris = new Debris(this);
    this.chunks = new Chunks(this);
    this.lightRow = new Float32Array(this.light.lw * 3 + 3);
    this.sky = new Uint8Array(n * 3);
    this.skyPx = new Uint32Array(n);
    this.setSky('night');
    this.hash = new Uint32Array(n); // per-cell colour-variant hash, fixed for the life of the sim
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      this.hash[y * this.w + x] = mix(Math.imul(x, 73856093) ^ Math.imul(y, 19349663));
    }
    this.rng = rng;
  }

  // ─── Public API ───────────────────────────────────────────────

  step(): void {
    const w = this.w, h = this.h, grid = this.grid, stamp = this.stamp;
    this.tickNum++;
    this.cur = (this.tickNum % 255) + 1;
    if (this.cur === 1) stamp.fill(0); // stamp values wrap every 255 ticks; drop stale ones
    const cur = this.cur, g = this.gravity, flip = this.tickNum & 1;
    this.eff = this.wind === 2 ? (((this.tickNum / 90) | 0) & 1 ? 1 : -1) : this.wind;
    // Rows from the gravity floor upward; x direction alternates each tick.
    for (let k = 0; k < h; k++) {
      const y = g === 1 ? h - 1 - k : k;
      for (let m = 0; m < w; m++) {
        const x = flip ? w - 1 - m : m;
        const i = y * w + x;
        const e = grid[i];
        if (e === 0 || stamp[i] === cur || INERT[e]) continue;
        // Interior fast path. A cell with a live counter (burning, growing, charged) still takes the slow path.
        if (BULK[e] && x > 0 && x < w - 1 && y > 0 && y < h - 1 && grid[i - 1] === e && grid[i + 1] === e &&
            grid[i - w] === e && grid[i + w] === e && (this.life[i] === 0 || !LIVE[e])) continue;
        this.update(i, x, y, e);
      }
    }
    this.debris.step();
    if (this.tickNum % 6 === 0 && this.chunks.detach() > 0) this.note(Re.COLLAPSE);
    this.chunks.step(this.swap, this.land);
  }

  setSky(name: SkyName): void {
    const s = paintSky(name, this.w, this.h);
    this.sky = s.rgb;
    this.ambient = s.ambient;
    this.packSky();
  }

  /** Paint dark earth behind the ground, so a crater or a mine gallery does not show the hills through it. */
  bury(): void {
    const { w, h, grid } = this;
    // High sand sits in an hourglass or a jar, not in the ground.
    const ground = (x: number, y: number): boolean => {
      const e = grid[y * w + Math.min(w - 1, Math.max(0, x))];
      return e === E_STONE || ((e === E_SAND || e === E_ASH) && y > h * 0.75);
    };
    for (let x = 0; x < w; x++) {
      let run = 0;
      for (let y = 0; y < h; y++) {
        if (run < 14) run = ground(x, y) && ground(x - 7, y) && ground(x + 7, y) ? run + 1 : 0; // posts are not ground either
        if (run < 3) continue;
        const i = y * w + x, v = (this.hash[i] >>> 4) & 7;
        this.sky[i * 3] = 24 + v; this.sky[i * 3 + 1] = 19 + v; this.sky[i * 3 + 2] = 22 + v;
      }
    }
    this.packSky();
  }

  private packSky(): void {
    const s = this.sky;
    for (let i = 0, k = 0; i < this.skyPx.length; i++, k += 3) this.skyPx[i] = 0xff000000 | (s[k + 2] << 16) | (s[k + 1] << 8) | s[k];
  }

  /** Reaction ids noted since the last call. */
  takeSeen(): number[] {
    const out: number[] = [];
    for (let k = 0; k < REACTION_COUNT; k++) if (this.seen[k]) { out.push(k); this.seen[k] = 0; }
    return out;
  }

  /** What the ticks since the last call sounded and felt like. */
  takeEffects(): Effects {
    const f = this.fx;
    this.fx = quiet();
    return f;
  }

  private note(r: number): void { this.seen[r] = 1; }

  private swap = (i: number, j: number): void => {
    this.move(i, j);
    this.stamp[i] = this.cur;
  };

  /** A loose piece has hit the ground: brittle parts break. */
  private land = ({ cells, speed }: { cells: number[]; speed: number }): void => {
    this.fx.thud = Math.max(this.fx.thud, Math.min(1, cells.length / 400) * speed);
    if (speed < 0.8) return;
    let broke = 0;
    for (const j of cells) {
      const n = this.grid[j];
      if ((n === E_GLASS || n === E_ICE) && this.rng() < 0.5) {
        this.throwCell(j, n === E_GLASS ? E_SAND : E_SNOW, (this.rng() - 0.5) * 2, -this.rng() * 1.4 * this.gravity);
        broke++;
      }
    }
    if (broke) { this.note(Re.SHATTER); this.fx.shatter = Math.max(this.fx.shatter, Math.min(1, broke / 60)); }
  };

  /** Lift cell j into the air as element e. False (and nothing changes) if too much is flying already. */
  private throwCell(j: number, e: number, vx: number, vy: number, life = 0): boolean {
    if (!this.debris.add(j % this.w, (j / this.w) | 0, vx, vy, e, life)) return false;
    this.put(j, E_EMPTY, 0);
    return true;
  }

  /** Send a cell of e flying from (x, y). */
  hurl(x: number, y: number, e: number, vx: number, vy: number, life = 0): void { this.debris.add(x, y, vx, vy, e, life); }

  /** `emit` (optional) is the element a painted Clone cell starts out pouring. */
  paint(x0: number, y0: number, x1: number, y1: number, element: number, radius: number, emit = 0): void {
    if (!(Number.isFinite(x0) && Number.isFinite(y0) && Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(radius))) return;
    if (!(element >= 0 && element < ELEMENT_COUNT)) return;
    const e = element | 0;
    this.emit = e === E_CLONE && emit > 0 && emit < ELEMENT_COUNT && emit !== E_CLONE ? emit | 0 : 0;
    const r = toInt(radius, 0, 64);
    // Clamp endpoints so the stroke stays bounded; discs that reach the grid still stamp.
    let x = toInt(x0, -r - 1, this.w + r), y = toInt(y0, -r - 1, this.h + r);
    const ex = toInt(x1, -r - 1, this.w + r), ey = toInt(y1, -r - 1, this.h + r);
    const dx = Math.abs(ex - x), sx = x < ex ? 1 : -1;
    const dy = -Math.abs(ey - y), sy = y < ey ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.disc(x, y, r, e);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }

  explode(x: number, y: number, radius: number): void {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(radius))) return;
    const w = this.w, h = this.h, grid = this.grid, life = this.life;
    const R = toInt(radius, 1, 64);
    // Clamp like paint(): off-grid centres keep their real position, so a far-off blast does nothing.
    const cx = toInt(x, -R - 1, w + R), cy = toInt(y, -R - 1, h + R);
    const inner = (R / 2) * (R / 2), R2 = R * R;
    this.onBlast?.(cx, cy, R);
    if (R > this.fx.boom) { this.fx.boom = R; this.fx.boomX = cx; this.fx.boomY = cy; }
    const push = 0.9 + R * 0.09;
    for (let dy = -R; dy <= R; dy++) {
      const yy = cy + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const xx = cx + dx;
        if (xx < 0 || xx >= w) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const j = yy * w + xx, n = grid[j];
        if (n === E_TNT) { if (life[j] === 0) { life[j] = this.ri(2, 8); this.note(Re.CHAIN); } continue; } // chain reaction
        const core = d2 <= inner, kind = KD[n];
        if (n === E_EMPTY) {
          const r = this.rng();
          if (core ? r < 0.3 : r < 0.04) this.place(j, E_FIRE);
          else if (!core && r < 0.06) this.place(j, E_SMOKE);
          else if (!core && r < 0.065) this.place(j, E_SPARK);
          continue;
        }
        if (n === E_VOID || n === E_CLONE) continue;
        // What the cell flies as: rock breaks into gravel, glass into sand.
        let as = n;
        if (kind === K_SOLID) {
          const breaks = core ? n !== E_METAL || this.rng() < 0.4
            : (n === E_WOOD || n === E_PLANT || n === E_GLASS || n === E_ICE || n === E_STONE) && this.rng() < 0.4;
          if (!breaks) continue;
          this.chunks.loosen(j);
          if (n === E_STONE || n === E_WALL) { as = E_GRAVEL; this.note(Re.RUBBLE); }
          else if (n === E_GLASS) as = E_SAND;
          else if (n === E_ICE) as = E_SNOW;
          else as = 0; // splinters: gone, or on fire
        } else if (kind === K_ENERGY || kind === K_GAS) {
          if (core) this.place(j, this.rng() < 0.3 ? E_FIRE : E_EMPTY);
          else if (FLAM[n] > 0 && this.rng() < 0.5) this.ignite(j, n);
          continue;
        } else if (FLAM[n] > 0 && this.rng() < (core ? 0.6 : 0.5)) as = 0;
        if (as === 0 || (core && this.rng() < 0.55)) { this.place(j, this.rng() < (core ? 0.3 : 0.5) ? E_FIRE : E_EMPTY); continue; }
        // Everything else is thrown outward in an arc, faster the closer it was.
        const dist = Math.sqrt(d2) || 1, v = push * (1.15 - dist / R) + this.rng() * 0.7;
        const vx = (dx / dist) * v + (this.rng() - 0.5) * 0.5, vy = (dy / dist) * v - (0.35 + this.rng() * 0.5) * this.gravity;
        if (!this.throwCell(j, as, vx, vy, as === n ? life[j] : 0) && as !== n) this.put(j, as, 0);
      }
    }
  }

  lightning(x: number, _y: number): void {
    if (!Number.isFinite(x)) return;
    const w = this.w, h = this.h, g = this.gravity, grid = this.grid;
    let cx = toInt(x, 0, w - 1);
    let y = g === 1 ? 0 : h - 1;
    let ix = cx, iy = y;
    while (y >= 0 && y < h) {
      const j = y * w + cx, n = grid[j];
      if (n !== E_EMPTY && KD[n] !== K_GAS) {
        ix = cx; iy = y;
        if (n === E_METAL) { this.fx.zap++; this.charge(j); return; } // earthed: the current runs along the metal instead
        break;
      }
      this.put(j, E_SPARK, this.ri(4, 6));
      ix = cx; iy = y;
      cx = toInt(cx + this.ri(-1, 1), 0, w - 1);
      y += g;
    }
    this.fx.zap++;
    this.explode(ix, iy, 5);
    for (let dy = -3; dy <= 3; dy++) {
      const yy = iy + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -3; dx <= 3; dx++) {
        const xx = ix + dx;
        if (xx < 0 || xx >= w) continue;
        const d2 = dx * dx + dy * dy, j = yy * w + xx, n = grid[j];
        if (n === E_SAND && d2 <= 9) { this.put(j, E_GLASS, 0); this.note(Re.FULGURITE); }
        else if (n === E_WATER && d2 <= 4) this.place(j, E_STEAM);
      }
    }
  }

  clear(): void {
    this.grid.fill(0);
    this.life.fill(0);
    this.stamp.fill(0);
    this.vel.fill(0);
    this.debris.clear();
    this.chunks.clear();
  }

  loadCells(buf: ArrayBuffer): void {
    const v = new DataView(buf);
    const count = Math.floor(buf.byteLength / 6);
    this.vel.fill(0);
    for (let k = 0; k < count; k++) {
      const o = k * 6;
      const x = v.getUint16(o, true), y = v.getUint16(o + 2, true);
      const e = v.getUint8(o + 4), l = v.getUint8(o + 5);
      if (x >= this.w || y >= this.h || e >= ELEMENT_COUNT) continue;
      const j = y * this.w + x;
      this.grid[j] = e;
      this.life[j] = l === 0 ? this.defLife(e) : l;
    }
  }

  serialize(): ArrayBuffer {
    const n = this.w * this.h;
    const buf = new ArrayBuffer(SAVE_HEADER_BYTES + n * 2);
    const v = new DataView(buf);
    v.setUint32(0, SAVE_MAGIC, true);
    v.setUint16(4, this.w, true);
    v.setUint16(6, this.h, true);
    const grid = new Uint8Array(buf, SAVE_HEADER_BYTES, n), life = new Uint8Array(buf, SAVE_HEADER_BYTES + n, n);
    grid.set(this.grid);
    life.set(this.life);
    this.debris.settleInto(grid, life);
    return buf;
  }

  deserialize(buf: ArrayBuffer): boolean {
    const n = this.w * this.h;
    if (buf.byteLength !== SAVE_HEADER_BYTES + n * 2) return false;
    const v = new DataView(buf);
    if (v.getUint32(0, true) !== SAVE_MAGIC || v.getUint16(4, true) !== this.w || v.getUint16(6, true) !== this.h) return false;
    const grid = new Uint8Array(buf, SAVE_HEADER_BYTES, n);
    for (let i = 0; i < n; i++) if (grid[i] >= ELEMENT_COUNT) return false;
    this.grid.set(grid);
    this.life.set(new Uint8Array(buf, SAVE_HEADER_BYTES + n, n));
    this.vel.fill(0);
    this.debris.clear();
    this.chunks.clear();
    return true;
  }

  render(out: Uint8ClampedArray): number {
    const w = this.w, h = this.h, grid = this.grid, life = this.life;
    const g = this.gravity, t = this.tickNum, light = this.light, sky = this.sky, amb = this.ambient;
    const census = this.census;
    census.fill(0);

    // Pass 1: gather light and what stands in its way.
    light.begin();
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++) {
        const e = grid[i];
        if (e === 0) continue;
        census[e]++;
        const kind = KD[e];
        if (kind === K_SOLID || kind === K_POWDER) light.block(x, y);
        const s = GLOW[e];
        if (s !== 0) {
          const cb = e * 12;
          light.add(x, y, COL[cb] / 255, COL[cb + 1] / 255, COL[cb + 2] / 255, s);
        } else if (life[i] > 0) {
          if (e === E_WOOD) light.add(x, y, 1, 0.4, 0.08, 0.08);
          else if (e === E_METAL && life[i] > 5) light.add(x, y, 0.5, 0.85, 1, 0.3);
          else if (e === E_THERMITE) light.add(x, y, 1, 0.9, 0.7, 0.35);
          else if (e === E_FIREWORK) light.add(x, y, 1, 0.6, 0.4, 0.3);
        }
      }
    }
    light.finish();
    this.fx.fire = census[E_FIRE];

    // Pass 2: colour every cell and light it.
    let count = this.debris.n;
    const stamp = this.stamp, cur = this.cur, depth = this.depth, lo = light.out, lw = light.lw, lit = light.lit, row = this.lightRow;
    const px = new Uint32Array(out.buffer, out.byteOffset, w * h); // one little-endian RGBA word per cell
    depth.fill(0);
    for (let y = 0; y < h; y++) {
      // Light is sampled between block centres.
      const ly = Math.max(0, (y - 1.5) / 4), ly0 = ly | 0, fy = ly - ly0;
      const a0 = ly0 * lw * 3, a1 = Math.min(ly0 + 1, light.lh - 1) * lw * 3;
      if (lit) for (let k = 0; k < lw * 3; k++) row[k] = lo[a0 + k] + (lo[a1 + k] - lo[a0 + k]) * fy;
      for (let x = 0; x < w; x++) {
        const i = y * w + x, e = grid[i], si = i * 3;
        const lk = x < 2 ? 0 : ((x - 2) >> 2) * 3; // the light blocks either side of this cell
        const lightHere = lit && row[lk] + row[lk + 1] + row[lk + 2] + row[lk + 3] + row[lk + 4] + row[lk + 5] > 0.01;
        if (e === 0 && !lightHere) { depth[x] = 0; px[i] = this.skyPx[i]; continue; }
        const liq = KD[e] === K_LIQUID;
        if (!liq) depth[x] = 0;
        const bgR = sky[si], bgG = sky[si + 1], bgB = sky[si + 2];
        let R = bgR, G = bgG, B = bgB, glows = false;
        if (e !== 0) {
          count++;
          const hv = this.hash[i];
          const nv = NV[e];
          const cb = (e * 4 + (nv > 1 && !liq ? hv % nv : 0)) * 3;
          R = COL[cb]; G = COL[cb + 1]; B = COL[cb + 2];
          const l = life[i];
          const flick = ((hv >>> 8) ^ t) & 31;
          switch (e) {
            case E_FIRE:
              if (l > 30) { R = 255; G = 236; B = 150; }
              else if (l > 12) { R = 255; G = 150; B = 30; }
              else { R = 190; G = 40; B = 12; }
              G += flick - 16; B += (flick >> 1) - 8;
              glows = true;
              break;
            case E_LAVA: {
              // Slow bright swells drifting through the melt, with a dark skin where it meets the air.
              const k = WAVE[(x * 2 + y + (t >> 2)) & 63] + WAVE[(y * 3 - x + (t >> 3)) & 63];
              R = 246 + k * 9; G = 96 + k * 34; B = 10 + k * 10;
              glows = true;
              break;
            }
            case E_SMOKE: {
              const a = l >= 40 ? 0.8 : l / 50;
              R = bgR + (R - bgR) * a; G = bgG + (G - bgG) * a; B = bgB + (B - bgB) * a;
              break;
            }
            case E_STEAM: {
              const a = l >= 60 ? 0.75 : l / 80;
              R = bgR + (R - bgR) * a; G = bgG + (G - bgG) * a; B = bgB + (B - bgB) * a;
              break;
            }
            case E_GAS:
              R = bgR + (R - bgR) * 0.75; G = bgG + (G - bgG) * 0.75; B = bgB + (B - bgB) * 0.75;
              break;
            case E_WOOD:
              if (l > 0) { R = 255; G = 100 + flick; B = 20; glows = true; }
              break;
            case E_SPARK: {
              const f = 0.35 + (0.65 * (l & 31)) / 31, pi = (l >> 5) * 3;
              R = SPARK_PAL[pi] * f; G = SPARK_PAL[pi + 1] * f; B = SPARK_PAL[pi + 2] * f;
              glows = true;
              break;
            }
            case E_TNT:
              if (l > 0 && (t & 2)) { R = 255; G = 240; B = 200; glows = true; }
              break;
            case E_METAL:
              if (l > 0) { const f = l / 9; R += (170 - R) * f; G += (240 - G) * f; B += (255 - B) * f; glows = l > 5; }
              break;
            case E_BATTERY:
              if (this.tickNum % PULSE < 10) { R += 80; G += 60; B += 40; }
              break;
            case E_CEMENT: { const f = 1 - 0.3 * (l / 255); R *= f; G *= f; B *= f; break; }
            case E_THERMITE:
              if (l > 0) { R = 255; G = 235 + (flick >> 1); B = 200 + flick; glows = true; }
              break;
            case E_CLONE:
              if (l > 0 && l < ELEMENT_COUNT) {
                const sb = l * 12;
                R = R * 0.6 + COL[sb] * 0.4; G = G * 0.6 + COL[sb + 1] * 0.4; B = B * 0.6 + COL[sb + 2] * 0.4;
              }
              break;
            default: break;
          }
          if (liq) {
            // Liquids shade by depth below the surface (no hash variant, no relief). The top layer catches the sky.
            const dp = depth[x];
            if (dp === 0) { R = R * 1.1 + 26; G = G * 1.1 + 26; B = B * 1.1 + 22; }
            else {
              let k = 1 - 0.03 * (dp < 14 ? dp : 14);
              // Ripples of light just under a water surface.
              if (dp < 9 && (e === E_WATER || e === E_CRYO)) k += 0.1 * WAVE[(x * 3 + dp * 9 + t) & 63] * WAVE[(x * 2 - dp * 5 - (t >> 1)) & 63] * (1 - dp / 9);
              R *= k; G *= k; B *= k;
            }
            if (e === E_WATER && this.vel[i] >= 4) { R += 40; G += 40; B += 26; } // falling water is white water
            if (dp < 255) depth[x] = dp + 1;
          } else if (!glows && KD[e] !== K_GAS && KD[e] !== K_ENERGY && stamp[i] !== cur) {
            // Relief: surfaces facing open sky catch light, undersides fall into shade. Moved cells skip it so falling grains do not flash.
            const uy = y - g, dy = y + g;
            if (uy >= 0 && uy < h && grid[uy * w + x] === 0) { R += 22; G += 22; B += 22; }
            else if (dy >= 0 && dy < h && grid[dy * w + x] === 0) { R *= 0.8; G *= 0.8; B *= 0.8; }
          }
          if (!glows && amb !== 1) { R *= amb; G *= amb; B *= amb; }
        }
        if (lightHere && !glows) {
          const f = x < 2 ? 0 : ((x - 2) & 3) / 4 + 0.125;
          const Lr = row[lk] + (row[lk + 3] - row[lk]) * f;
          const Lg = row[lk + 1] + (row[lk + 4] - row[lk + 1]) * f;
          const Lb = row[lk + 2] + (row[lk + 5] - row[lk + 2]) * f;
          // Matter reflects light in its own colour; open air shows a faint haze.
          const m = e === 0 ? 0.3 : 1.1, haze = e === 0 ? 62 : 26;
          R += R * Lr * m + Lr * haze; G += G * Lg * m + Lg * haze; B += B * Lb * m + Lb * haze;
        }
        px[i] = 0xff000000 | (clamp255(B) << 16) | (clamp255(G) << 8) | clamp255(R);
      }
    }

    // Pass 3: whatever is in the air.
    const d = this.debris;
    for (let k = 0; k < d.n; k++) {
      const x = d.x[k] | 0, y = d.y[k] | 0;
      if (y < 0 || y >= h) continue;
      const cb = (d.el[k] * 4 + (k % NV[d.el[k]])) * 3;
      px[y * w + x] = 0xff000000 | (clamp255(COL[cb + 2] + 20) << 16) | (clamp255(COL[cb + 1] + 20) << 8) | clamp255(COL[cb] + 20);
    }
    return count;
  }

  count(element: number): number {
    const grid = this.grid;
    let c = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === element) c++;
    return c + this.debris.count(element);
  }

  // ─── Helpers ──────────────────────────────────────────────────

  private ri(a: number, b: number): number {
    return a + Math.floor(this.rng() * (b - a + 1));
  }

  /** Index of neighbour k, or -1 if off the grid. */
  private nIdx(x: number, y: number, k: number): number {
    const nx = x + SX[k], ny = y + SY[k];
    return nx >= 0 && ny >= 0 && nx < this.w && ny < this.h ? ny * this.w + nx : -1;
  }

  /** Bitmask of what touches (x, y) in the 8-neighbourhood. */
  private nb(x: number, y: number): number {
    let m = 0;
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j];
      m |= BIT[n];
      if ((n === E_WOOD || n === E_THERMITE) && this.life[j] > 0) m |= B_HOT;
    }
    return m;
  }

  /** How many of the 8 neighbours of cell j hold element e. */
  private countAround(j: number, e: number): number {
    const x = j % this.w, y = (j / this.w) | 0;
    let c = 0;
    for (let k = 0; k < 8; k++) {
      const n = this.nIdx(x, y, k);
      if (n >= 0 && this.grid[n] === e) c++;
    }
    return c;
  }

  private defLife(e: number): number {
    switch (e) {
      case E_FIRE: return this.ri(25, 50);
      case E_STEAM: return this.ri(150, 220);
      case E_SMOKE: return this.ri(40, 80);
      case E_SPARK: return (this.ri(0, 7) << 5) | 20;
      default: return 0;
    }
  }

  /** Write a cell and mark it as touched this tick. */
  private put(j: number, e: number, l: number): void {
    this.grid[j] = e;
    this.life[j] = l;
    this.vel[j] = 0;
    this.stamp[j] = this.cur;
  }

  /** Create element e with its default life. */
  private place(j: number, e: number): void {
    this.put(j, e, this.defLife(e));
  }

  /** Swap cell i with cell j. The element arriving at j is marked as moved. */
  private move(i: number, j: number): void {
    const grid = this.grid, life = this.life, vel = this.vel;
    const e = grid[i], l = life[i], v = vel[i];
    grid[i] = grid[j]; life[i] = life[j]; vel[i] = vel[j];
    grid[j] = e; life[j] = l; vel[j] = v;
    this.stamp[j] = this.cur;
  }

  private sideStep(i: number, x: number, y: number, dir: number): boolean {
    const xx = x + dir;
    if (xx < 0 || xx >= this.w) return false;
    const j = y * this.w + xx;
    if (this.grid[j] !== 0) return false;
    this.move(i, j);
    return true;
  }

  /** Can an element e swap into a cell holding t? Rising uses the liquid rule, falling the density rule. */
  private accepts(e: number, t: number, rising: boolean): boolean {
    if (t === 0) return true;
    if (rising) return KD[t] === K_LIQUID;
    return (KD[t] === K_LIQUID || KD[t] === K_GAS) && DEN[t] < DEN[e];
  }

  /** Move straight in direction dy, else diagonally (random side first). */
  private drift(i: number, x: number, y: number, e: number, dy: number, rising: boolean): boolean {
    const w = this.w, grid = this.grid, yb = y + dy;
    if (yb < 0 || yb >= this.h) return false;
    if (this.accepts(e, grid[yb * w + x], rising)) { this.move(i, yb * w + x); return true; }
    const s = this.rng() < 0.5 ? -1 : 1;
    for (let k = 0; k < 2; k++) {
      const xx = x + (k === 0 ? s : -s);
      if (xx < 0 || xx >= w) continue;
      const j = yb * w + xx;
      if (this.accepts(e, grid[j], rising)) { this.move(i, j); return true; }
    }
    return false;
  }

  /** Slide sideways through empty cells, up to dist, dropping into the first hole. hy is the hole direction. */
  private flow(i: number, x: number, y: number, dist: number, hy: number, e: number, splash = false): boolean {
    const w = this.w, grid = this.grid, hr = y + hy;
    const holeRow = hr >= 0 && hr < this.h;
    const dir = this.rng() < 0.5 ? -1 : 1;
    let best = -1, hole = false;
    // A liquid looks four times further than it can slide in a tick, and heads for a hole it can see:
    // without that, a gently sloping surface finds no hole in reach and a lake fed at one end stays tilted.
    const look = KD[e] === K_LIQUID && !splash ? dist * 4 : dist;
    for (let s = 1; s <= look; s++) {
      const xx = x + dir * s;
      if (xx < 0 || xx >= w) break;
      const n = grid[y * w + xx];
      if (n !== 0) {
        // A heavier liquid shoulders a lighter one aside, so layers level out under each other.
        if (s === 1 && KD[n] === K_LIQUID && KD[e] === K_LIQUID && DEN[n] < DEN[e]) best = y * w + xx;
        break;
      }
      if (s <= dist) best = y * w + xx;
      if (holeRow && grid[hr * w + xx] === 0) { hole = true; break; }
    }
    if (best < 0) return false;
    if (!hole && !splash && KD[e] !== K_GAS) {
      // Still pool: no hole in reach, so creep one cell now and then instead of sliding the whole run every tick.
      if (this.rng() >= 0.2) return false;
      best = y * w + x + dir;
    }
    this.move(i, best);
    return true;
  }

  // ─── Per-element update ───────────────────────────────────────

  /** Accelerating fall: enters free cells at 1 + vel/2 per tick, checking each cell on the way. False if blocked straight down. */
  private fall(i: number, x: number, y: number, e: number): boolean {
    const g = this.gravity, w = this.w, h = this.h, grid = this.grid, vel = this.vel;
    const yb = y + g;
    if (yb < 0 || yb >= h) return false;
    const t1 = grid[yb * w + x];
    if (!this.accepts(e, t1, false)) return false;
    let v = Math.min(vel[i] + 1, TERM[e]), steps = 1;
    if (t1 !== 0) v = 0; // entering a liquid: slow to one cell
    else {
      const reach = 1 + (v >> 1);
      for (let s = 2; s <= reach; s++) {
        const yy = y + g * s;
        if (yy < 0 || yy >= h) break;
        const t = grid[yy * w + x];
        if (!this.accepts(e, t, false)) break;
        if (t !== 0) { v = 0; steps = 1; break; } // passing through a liquid: slow to one cell
        steps = s;
      }
    }
    vel[i] = v;
    if (KD[e] === K_LIQUID) this.fx.flow++;
    this.move(i, (y + g * steps) * w + x);
    return true;
  }

  /** Gravity step for powders and liquids: accelerating fall, then impact, then the sideways fallback. */
  private settle(i: number, x: number, y: number, e: number): void {
    const g = this.gravity, vel = this.vel;
    if (this.fall(i, x, y, e)) return;
    const liquid = KD[e] === K_LIQUID;
    const v = vel[i];
    if (v >= 3) { // impact: liquids splash, powders slide or hop
      vel[i] = 0;
      // A falling stream throws up droplets where it lands.
      const above = i - g * this.w;
      if (liquid && v >= 5 && e !== E_CEMENT && above >= 0 && above < this.grid.length && this.grid[above] === e && this.rng() < 0.12 &&
          this.throwCell(i, e, (this.rng() - 0.5) * 1.6, -(0.5 + this.rng() * 0.9) * g, this.life[i])) return;
      if (liquid) this.flow(i, x, y, DISP[e] + v, g, e, true);
      else if (!this.drift(i, x, y, e, g, false)) this.sideStep(i, x, y, this.rng() < 0.5 ? -1 : 1);
      return;
    }
    if (this.drift(i, x, y, e, g, false)) return;
    if (liquid) this.flow(i, x, y, DISP[e], g, e);
  }

  private update(i: number, x: number, y: number, e: number): void {
    switch (e) {
      case E_SAND: this.sand(i, x, y); break;
      case E_SNOW: this.snow(i, x, y); break;
      case E_ASH: case E_GUNPOWDER: case E_GRAVEL: this.powder(i, x, y, e); break;
      case E_SEED: this.seed(i, x, y); break;
      case E_WATER: this.water(i, x, y); break;
      case E_OIL: this.liquid(i, x, y, e); break;
      case E_ACID: this.acid(i, x, y); break;
      case E_LAVA: this.lava(i, x, y); break;
      case E_FIRE: this.fire(i, x, y); break;
      case E_WOOD: this.wood(i, x, y); break;
      case E_PLANT: this.plant(i, x, y); break;
      case E_ICE: this.ice(i, x, y); break;
      case E_STONE: this.stone(i, x, y); break;
      case E_STEAM: this.steam(i, x, y); break;
      case E_SMOKE: this.smoke(i, x, y); break;
      case E_GAS: this.gas(i, x, y, e); break;
      case E_FIREWORK: this.firework(i, x, y); break;
      case E_SPARK: this.spark(i, x, y); break;
      case E_CLONE: this.clone(i, x, y); break;
      case E_VOID: this.voidCell(i, x, y); break;
      case E_TNT: this.tnt(i, x, y); break;
      case E_FISH: this.fish(i, x, y); break;
      case E_METAL: this.metal(i); break;
      case E_BATTERY: this.battery(i, x, y); break;
      case E_CEMENT: this.cement(i, x, y); break;
      case E_CRYO: this.cryo(i, x, y); break;
      case E_THERMITE: this.thermite(i, x, y); break;
      case E_TERMITE: this.termite(i, x, y); break;
      default: break; // WALL and GLASS are inert
    }
  }

  private powder(i: number, x: number, y: number, e: number): void {
    const g = this.gravity;
    const b = y + g >= 0 && y + g < this.h ? i + g * this.w : -1;
    const airborne = b >= 0 && this.grid[b] === 0;
    const light = e === E_SNOW || e === E_ASH;
    if (airborne && this.eff !== 0 && this.rng() < (light ? 0.8 : 0.15) && this.sideStep(i, x, y, this.eff)) return;
    if (light) {
      if (airborne && this.rng() < 0.2 && this.sideStep(i, x, y, this.rng() < 0.5 ? -1 : 1)) return;
      if (this.rng() < 0.5) return;
    }
    this.settle(i, x, y, e);
  }

  private sand(i: number, x: number, y: number): void {
    if (this.nb(x, y) & B_HOT) {
      if (++this.life[i] >= 25) { this.put(i, E_GLASS, 0); this.note(Re.GLASS); return; }
    }
    this.powder(i, x, y, E_SAND);
  }

  private snow(i: number, x: number, y: number): void {
    const m = this.nb(x, y);
    if ((m & (B_HOT | B_STEAM)) || ((m & B_WATER) && this.rng() < 1 / 40)) { this.put(i, E_WATER, 0); this.note(Re.MELT); return; }
    // Snow open to the sky slowly sublimates, so a snow cloud settles into a blanket instead of burying the world.
    if (this.rng() < 1 / 3000) {
      const uy = y - this.gravity;
      if (uy >= 0 && uy < this.h && this.grid[uy * this.w + x] === 0) { this.put(i, E_EMPTY, 0); return; }
    }
    this.powder(i, x, y, E_SNOW);
  }

  private seed(i: number, x: number, y: number): void {
    const g = this.gravity, w = this.w;
    const yb = y + g;
    let resting = yb < 0 || yb >= this.h, below = 0;
    if (!resting) {
      below = this.grid[yb * w + x];
      resting = below !== 0 && KD[below] !== K_LIQUID && KD[below] !== K_GAS;
    }
    // Ash is fertile: a seed on ash roots into it with no water and grows about twice as tall.
    if (below === E_ASH) { this.put(yb * w + x, E_PLANT, 0); this.put(i, E_PLANT, this.ri(35, 60)); this.note(Re.ASH_ROOT); return; }
    if (resting && this.waterNear(x, y)) { this.put(i, E_PLANT, this.ri(10, 30)); this.note(Re.SPROUT); return; }
    this.powder(i, x, y, E_SEED);
  }

  private waterNear(x: number, y: number): boolean {
    for (let dy = -2; dy <= 2; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= this.h) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx;
        if (xx >= 0 && xx < this.w && this.grid[yy * this.w + xx] === E_WATER) return true;
      }
    }
    return false;
  }

  private water(i: number, x: number, y: number): void {
    if ((this.nb(x, y) & B_ICE) && this.rng() < 1 / 150) { this.put(i, E_ICE, 0); this.note(Re.FREEZE); return; }
    this.liquid(i, x, y, E_WATER);
  }

  private liquid(i: number, x: number, y: number, e: number): void {
    if (e === E_LAVA && this.rng() > 1 / 3) return; // viscous: moves about one tick in three
    this.settle(i, x, y, e);
  }

  private gas(i: number, x: number, y: number, e: number): void {
    if (this.eff !== 0 && this.rng() < 0.6 && this.sideStep(i, x, y, this.eff)) return;
    if (this.drift(i, x, y, e, -this.gravity, true)) return;
    this.flow(i, x, y, 3, -this.gravity, e);
  }

  private acid(i: number, x: number, y: number): void {
    for (let k = 0; k < 4; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j];
      if (n === 0 || n === E_ACID || n === E_WALL || n === E_GLASS || n === E_CLONE || n === E_VOID || KD[n] === K_GAS) continue;
      if (n === E_WATER) {
        if (this.rng() < 0.05) { this.place(i, E_WATER); this.note(Re.DILUTE); return; }
        continue;
      }
      if (this.rng() < (KD[n] === K_SOLID ? 0.05 : 0.15)) {
        const fumes = this.rng() < 0.1;
        this.note(fumes ? Re.FUMES : Re.ACID);
        if (KD[n] === K_SOLID) this.chunks.loosen(j);
        this.fx.hiss++;
        this.place(j, fumes ? E_GAS : E_EMPTY);
        if (this.rng() < 0.5) { this.place(i, E_EMPTY); return; }
      }
    }
    this.liquid(i, x, y, E_ACID);
  }

  private lava(i: number, x: number, y: number): void {
    const g = this.gravity, w = this.w, grid = this.grid;
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = grid[j];
      if (n === E_WATER || n === E_ICE || n === E_SNOW) {
        this.place(j, E_STEAM);
        this.put(i, E_STONE, 0);
        this.note(Re.STONE);
        this.fx.hiss++;
        return;
      }
      const f = FLAM[n];
      if (f > 0 && this.rng() < f) this.ignite(j, n);
    }
    const uy = y - g, under = grid[(y + g) * w + x];
    // Thin films lying on something crust over; a pool with lava all around stays molten, and so does a stream in the air.
    if (uy >= 0 && KD[under] !== K_EMPTY && under !== E_LAVA && uy < this.h && grid[uy * w + x] === 0 && this.rng() < 1 / 700 && this.countAround(i, E_LAVA) <= 2) {
      this.place(i, E_STONE);
      return;
    }
    this.liquid(i, x, y, E_LAVA);
  }

  private fire(i: number, x: number, y: number): void {
    const g = this.gravity, w = this.w, grid = this.grid;
    const l = this.life[i];
    if (l === 0) { this.place(i, this.rng() < 0.35 ? E_SMOKE : E_EMPTY); return; }
    this.life[i] = l - 1;
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = grid[j];
      if (n === E_WATER) {
        this.place(i, E_STEAM);
        if (this.rng() < 0.5) this.place(j, E_EMPTY);
        this.note(Re.STEAM);
        this.fx.hiss++;
        return;
      }
      if (n === E_CRYO) { this.place(i, E_EMPTY); return; }
      if (n === E_ICE || n === E_SNOW) {
        if (this.rng() < 0.2) { this.place(j, E_WATER); this.note(Re.MELT); }
        continue;
      }
      const f = FLAM[n];
      if (f > 0 && this.rng() < f) this.ignite(j, n);
    }
    if (this.rng() < 0.3) {
      const uy = y - g;
      const up = uy * w + x;
      if (uy >= 0 && uy < this.h && grid[up] === 0) this.move(i, up);
    }
  }

  /** Flammable cell j of type n catches fire. */
  private ignite(j: number, n: number): void {
    switch (n) {
      case E_WOOD: if (this.life[j] === 0 && !this.soaked(j)) this.life[j] = this.ri(130, 220); break;
      case E_OIL: this.put(j, E_FIRE, this.ri(30, 50)); this.note(Re.OIL_FIRE); break;
      case E_PLANT: this.chunks.loosen(j); this.put(j, E_FIRE, this.ri(20, 35)); break;
      case E_SEED: case E_TERMITE: this.put(j, E_FIRE, this.ri(20, 35)); break;
      case E_GAS: this.put(j, E_FIRE, this.ri(6, 12)); this.note(Re.GAS_FIRE); break;
      case E_GUNPOWDER:
        this.put(j, E_FIRE, 8);
        // A thin trail burns along like a fuse; packed powder goes off.
        if (this.rng() < 0.2 && this.countAround(j, E_GUNPOWDER) >= 6) { this.note(Re.GUNPOWDER); this.explode(j % this.w, (j / this.w) | 0, 4); }
        break;
      case E_FIREWORK: this.life[j] = this.ri(25, 45); break;
      case E_TNT: if (this.life[j] === 0) this.life[j] = this.ri(10, 20); break;
      case E_THERMITE: if (this.life[j] === 0) this.life[j] = this.ri(50, 90); break;
      default: break;
    }
  }

  /** Water lying on wood soaks a few cells into it, and wet wood does not catch. */
  private soaked(j: number): boolean {
    for (let k = 1, u = j; k <= 3; k++) {
      u -= this.gravity * this.w;
      if (u < 0 || u >= this.grid.length) return false;
      if (this.grid[u] === E_WATER) return true;
      if (this.grid[u] !== E_WOOD) return false;
    }
    return false;
  }

  private wood(i: number, x: number, y: number): void {
    const l = this.life[i];
    if (l === 0) return;
    for (let k = 0; k < 4; k++) {
      const j = this.nIdx(x, y, k);
      if (j >= 0 && this.grid[j] === E_WATER) {
        this.life[i] = 0;
        this.place(j, E_STEAM);
        this.note(Re.DOUSE);
        this.fx.hiss++;
        return;
      }
    }
    if (l <= 1) { this.place(i, this.rng() < 0.6 ? E_ASH : E_FIRE); this.chunks.loosen(i); this.note(Re.ASH); return; }
    this.life[i] = l - 1;
    if (this.rng() < 0.25) {
      const j = this.nIdx(x, y, this.ri(0, 7));
      if (j >= 0 && this.grid[j] === 0) this.place(j, E_FIRE);
    }
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j], f = FLAM[n];
      if (f > 0 && this.rng() < f) this.ignite(j, n);
    }
    if (this.rng() < 0.05) {
      const uy = y - this.gravity;
      if (uy >= 0 && uy < this.h && this.grid[uy * this.w + x] === 0) this.place(uy * this.w + x, E_SMOKE);
    }
  }

  private plant(i: number, x: number, y: number): void {
    const l = this.life[i], grid = this.grid, w = this.w;
    if (l === 0) {
      // A plant with room above it drinks a neighbouring water cell and puts on a few cells of growth.
      // (It used to turn the water itself into plant, which choked every lake it touched.)
      const uy = y - this.gravity;
      if (uy < 0 || uy >= this.h) return;
      const up = grid[uy * w + x];
      if (up !== 0 && up !== E_WATER) return;
      for (let k = 0; k < 4; k++) {
        const j = this.nIdx(x, y, k);
        if (j >= 0 && grid[j] === E_WATER && this.rng() < 1 / 30) {
          this.put(j, E_EMPTY, 0);
          this.life[i] = this.ri(3, 8);
          this.note(Re.DRINK);
          return;
        }
      }
      return;
    }
    if (this.rng() >= 0.25) return;
    const diag = this.rng() < 0.25;
    const nx = diag ? x + (this.rng() < 0.5 ? -1 : 1) : x;
    const ny = y - this.gravity;
    if (nx < 0 || nx >= w || ny < 0 || ny >= this.h) { this.life[i] = 0; return; }
    const t = ny * w + nx, n = grid[t];
    if (n !== 0 && n !== E_WATER) { this.life[i] = 0; return; }
    this.put(t, E_PLANT, l - 1);
    this.life[i] = 0;
    if (l >= 4 && this.rng() < 0.1) {
      const bx = x + (this.rng() < 0.5 ? -1 : 1);
      if (bx >= 0 && bx < w) {
        const bi = y * w + bx, bn = grid[bi];
        if (bn === 0 || bn === E_WATER) this.put(bi, E_PLANT, (l - 1) >> 1);
      }
    }
  }

  private ice(i: number, x: number, y: number): void {
    const m = this.nb(x, y);
    if (m & B_HOT ? this.rng() < 0.2 : (m & B_STEAM) !== 0 && this.rng() < 0.05) { this.put(i, E_WATER, 0); this.note(Re.MELT); }
  }

  private stone(i: number, x: number, y: number): void {
    // A crust with air above it stays cool enough to walk on.
    const up = i - this.gravity * this.w;
    if ((this.nb(x, y) & B_LAVA) && this.rng() < 1 / 3000 && this.grid[up] !== E_EMPTY) { this.put(i, E_LAVA, 0); this.note(Re.REMELT); }
  }

  private steam(i: number, x: number, y: number): void {
    if (this.life[i] === 0 || (this.nb(x, y) & (B_ICE | B_SNOW))) { this.put(i, E_WATER, 0); this.note(Re.RAIN); return; }
    this.life[i]--;
    this.gas(i, x, y, E_STEAM);
  }

  private smoke(i: number, x: number, y: number): void {
    if (this.life[i] === 0) { this.put(i, E_EMPTY, 0); return; }
    this.life[i]--;
    this.gas(i, x, y, E_SMOKE);
  }

  private firework(i: number, x: number, y: number): void {
    const l = this.life[i];
    if (l === 0) { this.powder(i, x, y, E_FIREWORK); return; }
    const g = this.gravity, w = this.w, grid = this.grid;
    let c = i, cy = y, life = l, blocked = false;
    for (let s = 0; s < 2 && life > 1; s++) {
      const ny = cy - g;
      if (ny < 0 || ny >= this.h) { blocked = true; break; }
      const t = ny * w + x, n = grid[t];
      if (n === E_FIREWORK) { // queue behind the rocket above, lighting it so the stack launches top first
        if (this.life[t] === 0) this.life[t] = this.ri(25, 45);
        break;
      }
      if (n !== 0 && KD[n] !== K_GAS) { blocked = true; break; }
      this.put(c, E_SPARK, (this.ri(0, 7) << 5) | 8); // trail
      life--;
      this.put(t, E_FIREWORK, life);
      c = t;
      cy = ny;
    }
    if (blocked || life <= 1) this.burst(x, cy);
  }

  private burst(cx: number, cy: number): void {
    const w = this.w;
    const R = this.ri(6, 9), col = this.ri(0, 7), count = this.ri(40, 70);
    this.put(cy * w + cx, E_EMPTY, 0);
    this.note(Re.FIREWORK);
    this.fx.pop++;
    for (let tries = 0, placed = 0; placed < count && tries < count * 8; tries++) {
      const dx = this.ri(-R, R), dy = this.ri(-R, R);
      if (dx * dx + dy * dy > R * R) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= this.h) continue;
      const j = y * w + x;
      if (this.grid[j] !== 0) continue;
      this.put(j, E_SPARK, (col << 5) | this.ri(15, 31));
      placed++;
    }
  }

  private spark(i: number, x: number, y: number): void {
    const l = this.life[i];
    const ttl = (l & 31) - 1;
    if (ttl <= 0) { this.place(i, E_EMPTY); return; }
    this.life[i] = (l & 0xe0) | ttl;
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j], f = FLAM[n];
      if (f > 0 && this.rng() < f * 0.3) this.ignite(j, n);
    }
    // 40% of moves try straight down, the rest pick a random neighbour.
    const j = this.rng() < 0.4 ? this.nIdx(x, y, this.gravity === 1 ? 3 : 2) : this.nIdx(x, y, this.ri(0, 7));
    if (j >= 0 && this.grid[j] === 0) this.move(i, j);
  }

  private clone(i: number, x: number, y: number): void {
    const src = this.life[i];
    if (src === 0) {
      for (let k = 0; k < 4; k++) {
        const j = this.nIdx(x, y, k);
        if (j < 0) continue;
        const n = this.grid[j];
        if (n !== 0 && n !== E_CLONE && n !== E_VOID && n !== E_WALL) { this.life[i] = n; this.note(Re.CLONE); return; }
      }
      return;
    }
    if (this.rng() >= (src === E_SNOW ? 0.05 : 0.5)) return; // snow falls as flakes, not as an avalanche
    const j = this.nIdx(x, y, this.ri(0, 7));
    if (j >= 0 && this.grid[j] === 0) this.place(j, src);
  }

  /** Lit TNT (life > 0) counts down, then blows. */
  private tnt(i: number, x: number, y: number): void {
    const l = this.life[i];
    if (l === 0) return;
    if (l > 1) { this.life[i] = l - 1; return; }
    this.put(i, E_EMPTY, 0);
    this.chunks.loosen(i);
    this.note(Re.TNT);
    this.explode(x, y, 9);
  }

  /** life bit 7 = heading (set: right), bits 0..6 = ticks spent out of water. */
  private fish(i: number, x: number, y: number): void {
    const grid = this.grid, w = this.w, l = this.life[i];
    if (this.nb(x, y) & B_HOT) { this.place(i, E_ASH); this.note(Re.FISH_COOK); return; }
    let wet = false;
    for (let k = 0; k < 4; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = grid[j];
      if (n === E_WATER) wet = true;
      else if (n === E_SEED) { // eat it; a fed fish spawns another in open water
        this.put(j, E_WATER, 0);
        this.life[j] = 0;
        const s = this.nIdx(x, y, this.ri(0, 7));
        if (s >= 0 && grid[s] === E_WATER && this.countAround(i, E_FISH) < 2) { this.put(s, E_FISH, this.rng() < 0.5 ? 128 : 0); this.note(Re.FISH_BREED); }
        return;
      }
    }
    if (!wet) {
      const air = (l & 127) + 1;
      if (air > 120) { this.put(i, E_EMPTY, 0); return; }
      this.life[i] = (l & 128) | air;
      if (this.rng() < 0.08) { // flop
        const j = this.nIdx(x, y, this.rng() < 0.5 ? 4 : 5);
        if (j >= 0 && grid[j] === 0) { this.move(i, j); return; }
      }
      this.powder(i, x, y, E_FISH);
      return;
    }
    let head = l & 128;
    this.life[i] = head;
    if (this.rng() < 0.45) return;
    const r = this.rng();
    const dx = r < 0.7 ? (head ? 1 : -1) : 0, dy = r < 0.7 ? 0 : r < 0.85 ? -1 : 1;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && nx < w && ny >= 0 && ny < this.h && grid[ny * w + nx] === E_WATER) { this.move(i, ny * w + nx); return; }
    if (dx !== 0) { head ^= 128; this.life[i] = head; }
  }

  /** Put a charge on idle metal at j. It runs a few cells each tick and ends in whatever the metal touches. */
  private charge(j: number): void { if (this.grid[j] === E_METAL && this.life[j] === 0) { this.life[j] = 9; this.stamp[j] = this.cur; this.note(Re.CONDUCT); } }

  /** life 9 = a charge arriving, 8..1 = cooling down, during which no charge can run back. */
  private metal(i: number): void {
    if (this.life[i] === 0) return;
    if (this.life[i] < 9) { this.life[i]--; return; }
    let front = [i];
    this.fx.zap = Math.max(this.fx.zap, 0.2);
    for (let s = 0; s < 3 && front.length; s++) {
      const next: number[] = [];
      for (const c of front) {
        this.life[c] = 8;
        const x = c % this.w, y = (c / this.w) | 0;
        for (let k = 0; k < 8; k++) {
          const j = this.nIdx(x, y, k);
          if (j < 0) continue;
          const n = this.grid[j];
          if (n === E_METAL) { if (this.life[j] === 0) { this.life[j] = 9; this.stamp[j] = this.cur; next.push(j); } continue; }
          if (FLAM[n] > 0) { this.ignite(j, n); this.note(Re.CIRCUIT); }
          else if (n === E_WATER && this.rng() < 0.1) this.place(j, E_STEAM);
          else if (n === E_FISH) this.place(j, E_ASH);
          else if (n === E_EMPTY && this.rng() < 0.01) this.put(j, E_SPARK, (5 << 5) | 6);
        }
      }
      front = next;
    }
  }

  private battery(i: number, x: number, y: number): void {
    if (this.tickNum % PULSE !== 0) return;
    for (let k = 0; k < 4; k++) { const j = this.nIdx(x, y, k); if (j >= 0) this.charge(j); }
  }

  private cement(i: number, x: number, y: number): void {
    if (this.rng() < 0.6 && ++this.life[i] >= 250) { this.put(i, E_STONE, 0); this.note(Re.SET); return; }
    if (this.life[i] > 170 || this.rng() < 0.5) return; // thickens, then stops flowing
    this.settle(i, x, y, E_CEMENT);
  }

  private cryo(i: number, x: number, y: number): void {
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j];
      let used = false;
      if (n === E_WATER) { this.put(j, E_ICE, 0); this.note(Re.CRYO_FREEZE); used = this.rng() < 0.3; }
      else if (n === E_LAVA) { this.put(j, E_STONE, 0); this.note(Re.CRYO_LAVA); this.fx.hiss++; used = this.rng() < 0.6; }
      else if (n === E_STEAM) { this.put(j, E_SNOW, 0); this.note(Re.SNOWFALL); used = this.rng() < 0.2; }
      else if (n === E_FIRE) { this.put(j, E_EMPTY, 0); used = this.rng() < 0.2; }
      else if ((n === E_WOOD || n === E_THERMITE) && this.life[j] > 0) { this.life[j] = 0; used = true; }
      if (used) { this.put(i, E_EMPTY, 0); return; }
    }
    // Boils away where it meets the air.
    const uy = y - this.gravity;
    if (this.rng() < 1 / 260 && uy >= 0 && uy < this.h && this.grid[uy * this.w + x] === 0) { this.put(i, E_EMPTY, 0); return; }
    this.settle(i, x, y, E_CRYO);
  }

  /** life > 0 = burning. Hot enough to turn rock, metal and even wall to lava. */
  private thermite(i: number, x: number, y: number): void {
    const l = this.life[i];
    if (l > 0) {
      if (l === 1) { this.place(i, this.rng() < 0.3 ? E_LAVA : E_FIRE); return; }
      this.life[i] = l - 1;
      for (let k = 0; k < 2; k++) {
        const j = this.nIdx(x, y, this.ri(0, 7));
        if (j < 0) continue;
        const n = this.grid[j];
        if (n === E_EMPTY) { if (this.rng() < 0.1) this.put(j, E_SPARK, (1 << 5) | this.ri(6, 14)); }
        else if (FLAM[n] > 0) this.ignite(j, n);
        else if ((n === E_STONE || n === E_WALL || n === E_METAL || n === E_GLASS || n === E_GRAVEL || n === E_SAND) && this.rng() < 0.32) {
          if (KD[n] === K_SOLID) this.chunks.loosen(j);
          this.put(j, E_LAVA, 0);
          this.note(Re.THERMITE);
        }
      }
    }
    this.powder(i, x, y, E_THERMITE);
  }

  /** life bit 7 = heading (set: right), bits 0..6 = meals since the last young. */
  private termite(i: number, x: number, y: number): void {
    const grid = this.grid, w = this.w;
    const m = this.nb(x, y);
    if (m & B_HOT) { this.place(i, E_ASH); return; }
    if ((m & B_WATER) && this.rng() < 0.03) { this.put(i, E_EMPTY, 0); return; }
    if (this.rng() < 0.4) return;
    const k0 = this.ri(0, 7);
    for (let k = 0; k < 8; k++) {
      const j = this.nIdx(x, y, (k + k0) & 7);
      if (j < 0) continue;
      const n = grid[j];
      if (n !== E_WOOD && n !== E_PLANT && n !== E_SEED) continue;
      if (this.rng() < 0.7) return; // chewing
      const l = this.life[i];
      this.put(j, E_EMPTY, 0);
      if (n !== E_SEED) this.chunks.loosen(j);
      this.note(Re.TERMITE);
      this.move(i, j);
      if ((l & 127) >= 14) { this.life[j] = l & 128; this.put(i, E_TERMITE, (l & 128) ^ 128); }
      else this.life[j] = l + 1;
      return;
    }
    if (this.rng() < 1 / 2500) { this.put(i, E_EMPTY, 0); return; } // starved
    // Walk along anything firm, turning back at dead ends.
    const dir = this.life[i] & 128 ? 1 : -1;
    for (const dy of [0, -this.gravity, this.gravity]) {
      const xx = x + dir, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= this.h) continue;
      const j = yy * w + xx;
      if (grid[j] !== 0) continue;
      const f = yy + this.gravity;
      if (f < 0 || f >= this.h || grid[f * w + xx] !== 0) { this.move(i, j); return; }
    }
    const yb = y + this.gravity;
    if (yb >= 0 && yb < this.h && grid[yb * w + x] === 0) { this.powder(i, x, y, E_TERMITE); return; }
    if (this.rng() < 0.3) this.life[i] ^= 128;
  }

  private voidCell(i: number, x: number, y: number): void {
    for (let k = 0; k < 4; k++) {
      const j = this.nIdx(x, y, k);
      if (j < 0) continue;
      const n = this.grid[j];
      if (n !== 0 && n !== E_VOID && n !== E_WALL && n !== E_CLONE) this.place(j, E_EMPTY);
    }
  }

  // ─── Paint ────────────────────────────────────────────────────

  private disc(cx: number, cy: number, r: number, e: number): void {
    const r2 = r * r, w = this.w, h = this.h;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= w || dx * dx + dy * dy > r2) continue;
        this.brush(y * w + x, e, r);
      }
    }
  }

  private brush(j: number, e: number, r: number): void {
    if (this.ink < 1 || this.mask?.[j]) return;
    if (e === E_EMPTY) { if (this.grid[j] !== 0) this.ink--; this.grid[j] = 0; this.life[j] = 0; this.vel[j] = 0; return; }
    const cur = this.grid[j];
    if (e === E_FIRE && FLAM[cur] > 0) { if (this.life[j] === 0) { this.ignite(j, cur); this.ink--; } return; } // a flame brush lights what it touches
    if (e === E_FISH || e === E_TERMITE) {
      if (cur !== 0 && (e === E_TERMITE || cur !== E_WATER)) return;
      if (r > 0 && this.rng() >= 0.06) return; // a shoal, not a block of fish
    } else if (KD[e] === K_SOLID) {
      if (KD[cur] === K_SOLID) return;
    } else if (cur !== 0 || (r > 0 && this.rng() >= 0.6)) {
      return; // non-solids only fill empty cells, and only most of a stamp unless radius 0
    }
    this.ink--;
    this.grid[j] = e;
    this.life[j] = this.emit || this.defLife(e);
    this.vel[j] = 0;
  }
}
