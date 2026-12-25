// The rules of a puzzle, run next to the engine: what may be drawn where, how much ink is left, and whether it is won.
import type { SkyName } from './sky';
import { Folk } from './folk';
import type { Sim } from './sim';
import { BRUSH_SIZES, Element, KIND, TOOLS, type ToolDef } from './types';
import { Canvas, mulberry32 } from './scenes';

export interface Rect { x: number; y: number; w: number; h: number }

export type Goal =
  /** Have at least `n` cells of the element inside the zone. */
  | { kind: 'fill'; element: Element; zone: Rect; n: number; text: string }
  /** Have at most `n` cells of the element (any solid if left out) inside the zone, or anywhere. */
  | { kind: 'clear'; element?: Element; zone?: Rect; n: number; text: string }
  /** Bring `n` people to the door. */
  | { kind: 'rescue'; n: number; text: string }
  /** When the time is up, at least `share` of the element in the zone must still be there. */
  | { kind: 'guard'; element: Element; zone: Rect; share: number; secs: number; text: string }
  /** When the time is up, at most `n` cells of the element may be in the zone. */
  | { kind: 'keepout'; element: Element; zone: Rect; n: number; secs: number; text: string };

export interface Level {
  id: string;
  name: string;
  /** One or two sentences: the aim, and the idea that solves it. */
  brief: string;
  sky: SkyName;
  /** Tool ids the player may use. */
  tools: string[];
  /** Cells of material in the bottle. */
  ink: number;
  /** Ink that may be used for three stars and for two. */
  par: [number, number];
  /** Brush size to start with (index into BRUSH_SIZES). */
  brush: number;
  goals: Goal[];
  /** Where nothing may be drawn. Goal zones are always closed. */
  shut?: Rect[];
  /** People enter here one by one and look for the door. */
  hatch?: { x: number; y: number; dir: 1 | -1; n: number; every?: number };
  door?: { x: number; y: number };
  gravity?: boolean;
  /** Nothing moves until the player says so, so the first strokes can be drawn in peace. */
  plan?: boolean;
  build(c: Canvas): void;
}

export interface GoalStatus { text: string; have: number; need: number; done: boolean }

export interface GameStatus {
  state: 'play' | 'won' | 'lost';
  reason: string;
  ink: number;
  used: number;
  stars: number;
  goals: GoalStatus[];
  /** Seconds left on a guard or keepout goal. */
  clock: number;
}

/** What one use of a tool that draws nothing costs: a bigger bomb takes more of the bottle. */
export const costOf = (id: string, radius: number): number => (id === 'explode' ? Math.round((radius * radius) / 3) : 60);
const CHECK = 6; // ticks between looks at the goals
const HOLD = 8; // looks in a row at which every goal must be met
const inside = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
export const zonesOf = (l: Level): Rect[] => l.goals.flatMap((g) => ('zone' in g && g.zone ? [g.zone] : []));

export class Game {
  state: GameStatus['state'] = 'play';
  private reason = '';
  private held = 0;
  private ticks = 0;
  private sent = 0;
  private saved = 0;
  private dry = 0;
  private least: number;
  private now: GoalStatus[];
  private base: number[];
  readonly folk: Folk;

  constructor(readonly sim: Sim, readonly level: Level, seed = 1) {
    sim.clear();
    sim.gravity = 1;
    sim.wind = 0;
    sim.setSky(level.sky);
    const c = new Canvas(mulberry32(seed));
    level.build(c);
    c.paintOnto(sim.grid, sim.life, sim.w);
    if (level.sky !== 'room') sim.bury();
    const shut = [...zonesOf(level), ...(level.shut ?? [])];
    if (level.door) shut.push({ x: level.door.x - 5, y: level.door.y - 10, w: 11, h: 12 });
    if (level.hatch) shut.push({ x: level.hatch.x - 6, y: level.hatch.y - 9, w: 13, h: 12 });
    const mask = new Uint8Array(sim.w * sim.h);
    for (const r of shut) for (let y = Math.max(0, r.y); y < Math.min(sim.h, r.y + r.h); y++) for (let x = Math.max(0, r.x); x < Math.min(sim.w, r.x + r.w); x++) mask[y * sim.w + x] = 1;
    sim.mask = mask;
    sim.ink = level.ink;
    // Less ink than this buys nothing: the smallest bomb, if bombs are all there is.
    this.least = level.tools.every((t) => t === 'explode') ? costOf('explode', BRUSH_SIZES[0] * 4 + 6) : 1;
    this.folk = new Folk(sim);
    sim.onBlast = (x, y, r) => this.folk.blast(x, y, r * 0.8);
    this.base = level.goals.map((g) => (g.kind === 'guard' ? this.count(g.element, g.zone) : 0));
    this.now = this.goals();
  }

  /** Detach from the engine, which goes back to unlimited drawing. */
  end(): void {
    this.sim.mask = null;
    this.sim.ink = Infinity;
    this.sim.onBlast = null;
  }

  allows(id: string): ToolDef | undefined {
    return this.state === 'play' && this.level.tools.includes(id) ? TOOLS.find((t) => t.id === id) : undefined;
  }

  /** Use a tool that draws nothing. False if it may not be used here. */
  spend(id: string, x: number, y: number, radius = 0): boolean {
    const cost = costOf(id, radius);
    if (!this.allows(id) || this.sim.ink < cost || this.sim.mask?.[y * this.sim.w + x]) return false;
    this.sim.ink -= cost;
    return true;
  }

  tick(): void {
    const { level, folk } = this;
    this.ticks++;
    const hatch = level.hatch;
    if (hatch && this.sent < hatch.n && this.ticks % (hatch.every ?? 50) === 1) { folk.add(hatch.x, hatch.y, hatch.dir); this.sent++; }
    folk.step();
    const door = level.door;
    if (door) folk.list = folk.list.filter((p) => {
      const home = Math.abs(p.x - door.x) <= 2 && Math.abs(p.y - door.y) <= 5;
      if (home) { this.saved++; this.dry = 0; }
      return !home;
    });
    if (this.state !== 'play') return;
    if (this.ticks % CHECK !== 0) return;
    const goals = this.now = this.goals();
    const timed = level.goals.some((g) => 'secs' in g);
    if (timed ? this.clock() <= 0 : true) this.held = goals.every((g) => g.done) ? this.held + 1 : 0;
    if (this.held >= (timed ? 1 : HOLD)) { this.state = 'won'; return; }
    if (timed && this.clock() <= 0) return this.lose('Time ran out before it was safe.');
    level.goals.forEach((g, k) => {
      if (g.kind === 'guard' && goals[k].have < goals[k].need) this.lose('Too much of it was lost.');
      if (g.kind === 'keepout' && goals[k].have > g.n) this.lose('Too much got in.');
      if (g.kind === 'rescue' && hatch && hatch.n - folk.lost < g.n) this.lose('Too many were lost.');
    });
    // Out of ink with nothing left to happen: say so instead of leaving the player waiting.
    this.dry = this.sim.ink < this.least && !timed ? this.dry + 1 : 0;
    if (this.dry > (60 * 25) / CHECK) this.lose('Out of ink.');
  }

  private lose(reason: string): void {
    if (this.state !== 'play') return;
    this.state = 'lost';
    this.reason = reason;
  }

  private count(element: number | undefined, zone?: Rect): number {
    const { grid, w, h } = this.sim, z = zone ?? { x: 0, y: 0, w, h };
    let n = 0;
    for (let y = Math.max(0, z.y); y < Math.min(h, z.y + z.h); y++) for (let x = Math.max(0, z.x); x < Math.min(w, z.x + z.w); x++) {
      const e = grid[y * w + x];
      if (element === undefined ? KIND[e] === 4 : e === element) n++;
    }
    return n;
  }

  private goals(): GoalStatus[] {
    return this.level.goals.map((g, k) => {
      if (g.kind === 'rescue') return { text: g.text, have: this.saved, need: g.n, done: this.saved >= g.n };
      const have = this.count(g.element, g.zone);
      if (g.kind === 'fill') return { text: g.text, have, need: g.n, done: have >= g.n };
      if (g.kind === 'guard') { const need = Math.ceil(this.base[k] * g.share); return { text: g.text, have, need, done: have >= need }; }
      return { text: g.text, have, need: g.n, done: have <= g.n };
    });
  }

  private clock(): number {
    const secs = Math.max(0, ...this.level.goals.map((g) => ('secs' in g ? g.secs : 0)));
    return Math.max(0, secs - this.ticks / 60);
  }

  status(): GameStatus {
    const ink = Math.max(0, Math.floor(this.sim.ink)), used = this.level.ink - ink, [three, two] = this.level.par;
    return {
      state: this.state, reason: this.reason, ink, used, goals: this.now, clock: this.clock(),
      stars: used <= three ? 3 : used <= two ? 2 : 1,
    };
  }

  /** People, the hatch and the door, drawn over a finished frame. */
  draw(px: Uint32Array): void {
    const { w } = this.sim, { hatch, door } = this.level;
    const box = (x0: number, y0: number, bw: number, bh: number, c: number): void => {
      for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) if (x >= 0 && y >= 0 && x < w && y < this.sim.h) px[y * w + x] = c;
    };
    if (hatch) { box(hatch.x - 4, hatch.y - 8, 9, 2, 0xff5a6a80); box(hatch.x - 4, hatch.y - 6, 1, 3, 0xff4a566a); box(hatch.x + 4, hatch.y - 6, 1, 3, 0xff4a566a); }
    if (door) {
      box(door.x - 4, door.y - 9, 9, 10, 0xff2c4a7a);
      box(door.x - 3, door.y - 8, 7, 9, (this.ticks >> 4) & 1 ? 0xff8ef0ff : 0xff7ce0f8);
      box(door.x - 5, door.y - 10, 11, 1, 0xff4068a8);
    }
    this.folk.draw(px);
  }
}
