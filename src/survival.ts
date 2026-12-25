// Last Village: eight people, one disaster after another, each worse than the one before. Between disasters the player
// picks a gift and builds for as long as they like; then the sky falls again. Runs next to the engine like a puzzle does.
import { Folk } from './folk';
import { costOf } from './game';
import { Canvas, mulberry32, tree } from './scenes';
import type { Sim } from './sim';
import { Element as E, KIND, TOOLS, type ToolDef } from './types';

export type Kind = 'meteors' | 'embers' | 'acid' | 'lightning' | 'rocks' | 'lava';
export const DISASTERS: Record<Kind, { name: string; advice: string }> = {
  meteors: { name: 'Meteors', advice: 'They blow up where they land. Give them something else to hit first.' },
  embers: { name: 'Fire rain', advice: 'Wood burns, stone and wall do not. Water puts people and roofs out.' },
  acid: { name: 'Acid rain', advice: 'Acid eats stone and wood. Wall and glass hold it off.' },
  lightning: { name: 'Lightning', advice: 'It strikes the highest thing below it. Keep a roof well above their heads.' },
  rocks: { name: 'Rockfall', advice: 'Rubble buries people. A sloping roof sheds it.' },
  lava: { name: 'Lava', advice: 'It wells up at both edges. A wall across its path holds it, water and cryo turn it to stone.' },
};

interface Gift { id: string; name: string; text: string; tool?: string; once?: boolean }
const GIFTS: Gift[] = [
  { id: 'ink', name: 'Bigger bottle', text: '150 more ink in every round.' },
  { id: 'people', name: 'Newcomers', text: 'Two more people move in.' },
  { id: 'dig', name: 'Clean-up crew', text: 'All the loose rubble, sand and ash is carted away.' },
  { id: 'hardy', name: 'Thick coats', text: 'People take twice as long to burn.', once: true },
  { id: 'cryo', name: 'Cryo', text: 'Snuffs out fire and turns lava to stone.', tool: 'cryo', once: true },
  { id: 'metal', name: 'Metal', text: 'Stands up to blasts, and lightning runs along it.', tool: 'metal', once: true },
  { id: 'glass', name: 'Glass', text: 'Acid cannot touch it, and you can see through it.', tool: 'glass', once: true },
  { id: 'cement', name: 'Cement', text: 'Pour it in a hole and it sets level.', tool: 'cement', once: true },
  { id: 'void', name: 'Void', text: 'Swallows anything that falls on it.', tool: 'void', once: true },
];
const FIRST_TOOLS = ['wall', 'water', 'eraser'];
const PEOPLE = 8, INK = 450, STORM = 15 * 60, GROUND = 150;

export interface VillageStatus {
  phase: 'build' | 'storm' | 'gift' | 'over';
  /** The round being built for or fought; `survived` counts the finished ones. */
  round: number;
  survived: number;
  people: number;
  ink: number;
  full: number;
  /** Seconds left of the storm. */
  clock: number;
  next: Kind[];
  tools: string[];
  gifts: { id: string; name: string; text: string }[];
}

interface Rock { x: number; y: number; vx: number; vy: number; r: number }

export class Village {
  phase: VillageStatus['phase'] = 'build';
  private round = 1;
  private left = 0;
  private full = INK;
  private tools = [...FIRST_TOOLS];
  private gifts: Gift[] = [];
  private taken = new Set<string>();
  private next: Kind[] = [];
  private rocks: Rock[] = [];
  private rng: () => number;
  readonly folk: Folk;

  constructor(readonly sim: Sim, seed: number) {
    this.rng = mulberry32(seed);
    sim.clear();
    sim.gravity = 1;
    sim.wind = 0;
    sim.setSky('dusk');
    const c = new Canvas(mulberry32(seed));
    c.rect(0, GROUND, sim.w, sim.h - GROUND, E.STONE);
    tree(c, 26, GROUND, 24);
    tree(c, 292, GROUND, 28);
    // Awnings: a little cover to start with. Their posts are only drawn, so nobody is locked in.
    for (const x of AWNINGS) { c.rect(x, GROUND - 14, 44, 2, E.WOOD); c.rect(x - 1, GROUND - 15, 46, 1, E.STONE); }
    c.paintOnto(sim.grid, sim.life, sim.w);
    sim.bury();
    sim.mask = null;
    sim.ink = this.full;
    this.folk = new Folk(sim);
    this.settle(PEOPLE);
    sim.onBlast = (x, y, r) => this.folk.blast(x, y, r * 0.8);
    this.forecast();
  }

  end(): void { this.sim.mask = null; this.sim.ink = Infinity; this.sim.onBlast = null; }

  allows(id: string): ToolDef | undefined {
    return (this.phase === 'build' || this.phase === 'storm') && this.tools.includes(id) ? TOOLS.find((t) => t.id === id) : undefined;
  }
  spend(id: string, _x: number, _y: number, radius = 0): boolean {
    const cost = costOf(id, radius);
    if (!this.allows(id) || this.sim.ink < cost) return false;
    this.sim.ink -= cost;
    return true;
  }

  /** 'go' starts the storm; anything else is the id of a gift on offer. */
  choose(id: string): void {
    if (id === 'go' && this.phase === 'build') {
      this.phase = 'storm';
      this.left = STORM;
      return;
    }
    const g = this.phase === 'gift' ? this.gifts.find((q) => q.id === id) : undefined;
    if (!g) return;
    this.taken.add(g.id);
    if (g.tool) this.tools.splice(this.tools.length - 1, 0, g.tool);
    if (g.id === 'ink') this.full += 150;
    if (g.id === 'people') this.settle(2);
    if (g.id === 'hardy') this.folk.toughness = 0.5;
    if (g.id === 'dig') this.sweep([E.GRAVEL, E.SAND, E.ASH, E.GLASS]);
    this.gifts = [];
    this.round++;
    this.sim.ink = this.full;
    this.forecast();
    this.phase = 'build';
  }

  tick(): void {
    this.folk.step();
    if (this.phase === 'over') return;
    if (this.folk.list.length === 0) { this.phase = 'over'; return; }
    if (this.phase === 'storm') {
      this.left--;
      // Quiet for the last two seconds, so what is in the air still counts.
      if (this.left > 120) for (const k of this.next) this.strike(k);
      if (this.left <= 0) this.calm();
    }
    this.fly();
  }

  private forecast(): void {
    const order: Kind[] = ['embers', 'rocks', 'meteors'];
    if (this.round <= order.length) { this.next = [order[this.round - 1]]; return; }
    const all = Object.keys(DISASTERS) as Kind[], last = this.next;
    const fresh = all.filter((k) => !last.includes(k));
    const n = this.round >= 12 ? 3 : this.round >= 6 ? 2 : 1;
    this.next = [];
    while (this.next.length < n) this.next.push(...fresh.splice(Math.floor(this.rng() * fresh.length), 1));
  }

  /** One tick of a disaster. */
  private strike(kind: Kind): void {
    const { sim, rng } = this, w = sim.w;
    const n = this.round * 1.5 + (this.round * this.round) / 12; // gets worse faster and faster
    const often = (perSecond: number): boolean => rng() < perSecond / 60;
    const rain = (perSecond: number, e: number, life = 0): void => {
      for (let q = perSecond / 60; q > 0; q--) if (rng() < q) this.drop(2 + Math.floor(rng() * (w - 4)), e, life);
    };
    if (kind === 'meteors' && often(0.5 + n * 0.16)) {
      const x = rng() * w;
      this.rocks.push({ x, y: -4, vx: (w / 2 - x) / 260 + (rng() - 0.5) * 0.6, vy: 1.1 + rng() * 0.5, r: Math.min(30, 6 + n * 1.4) });
    }
    if (kind === 'embers') for (let q = (50 + n * 22) / 60; q > 0; q--) if (rng() < q) sim.hurl(rng() * w, 0, E.FIRE, (rng() - 0.5) * 1.5, rng(), 90);
    if (kind === 'acid') rain(50 + n * 25, E.ACID);
    if (kind === 'rocks' && often(2 + n * 0.5)) {
      const x = 6 + Math.floor(rng() * (w - 12)), r = 2 + Math.floor(rng() * Math.min(6, 2 + n / 2));
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) this.drop(x + i, E.GRAVEL, 0, r + j);
    }
    if (kind === 'lightning' && often(0.5 + n * 0.16)) {
      const p = this.folk.list[Math.floor(rng() * this.folk.list.length)];
      sim.lightning(Math.round((p && rng() < 0.6 ? p.x : rng() * w) + (rng() - 0.5) * 30), 0);
    }
    if (kind === 'lava') for (const x of [1, w - 2]) for (let q = 0; q < Math.min(4, 0.8 + n * 0.25); q++) if (rng() < 0.7) this.drop(x, E.LAVA, 0, GROUND - 22 - Math.floor(rng() * 4));
  }

  private drop(x: number, e: number, life = 0, y = 0): void {
    const { sim } = this, j = y * sim.w + x;
    if (x < 0 || x >= sim.w || sim.grid[j] !== 0) return;
    sim.grid[j] = e;
    sim.life[j] = life;
  }

  private fly(): void {
    const { sim } = this;
    this.rocks = this.rocks.filter((m) => {
      m.x += m.vx;
      m.y += m.vy;
      const x = Math.round(m.x), y = Math.round(m.y);
      if (x < 0 || x >= sim.w) return false;
      if (y < 1) return true;
      const k = y >= sim.h ? 4 : KIND[sim.grid[y * sim.w + x]];
      if (k === 4 || k === 1 || k === 2) { sim.explode(x, y, m.r); return false; }
      for (let q = 0; q < 2; q++) this.drop(x + Math.round((this.rng() - 0.5) * 3), E.FIRE, 12, y - 1);
      return true;
    });
  }

  private calm(): void {
    this.rocks = [];
    this.sweep([E.FIRE, E.ACID, E.LAVA, E.SMOKE]);
    const { grid } = this.sim; // half the rubble is gone by morning
    for (let i = 0; i < grid.length; i++) if (grid[i] === E.GRAVEL && this.rng() < 0.5) grid[i] = 0;
    for (let i = 0; i < this.sim.grid.length; i++) if (this.sim.grid[i] === E.WOOD) this.sim.life[i] = 0;
    this.folk.heal();
    this.phase = 'gift';
    const pool = GIFTS.filter((g) => !(g.once && this.taken.has(g.id)));
    this.gifts = [];
    while (this.gifts.length < 3) this.gifts.push(...pool.splice(Math.floor(this.rng() * pool.length), 1));
  }

  private sweep(what: number[]): void {
    const { grid, life } = this.sim;
    for (let i = 0; i < grid.length; i++) if (what.includes(grid[i])) { grid[i] = 0; life[i] = 0; }
  }

  /** New people arrive on open ground. */
  private settle(n: number): void {
    const { sim, rng } = this;
    for (let k = 0; k < n; k++) {
      const x = 40 + Math.floor(rng() * (sim.w - 80));
      let y = sim.h - 1;
      while (y > 6 && !this.folk.free(x, y)) y--;
      this.folk.add(x, y, rng() < 0.5 ? 1 : -1, true);
    }
  }

  status(): VillageStatus {
    return {
      phase: this.phase, round: this.round, survived: this.phase === 'gift' ? this.round : this.round - 1,
      people: this.folk.list.length, ink: Math.max(0, Math.floor(this.sim.ink)), full: this.full,
      clock: this.phase === 'storm' ? Math.ceil(this.left / 60) : 0, next: this.next, tools: this.tools,
      gifts: this.gifts.map(({ id, name, text }) => ({ id, name, text })),
    };
  }

  draw(px: Uint32Array): void {
    const { w, h, grid } = this.sim;
    for (const x of AWNINGS) for (const post of [x + 3, x + 40]) {
      if (grid[(GROUND - 14) * w + post] !== E.WOOD) continue;
      for (let y = GROUND - 12; y < GROUND; y++) if (grid[y * w + post] === 0) px[y * w + post] = 0xff24406a;
    }
    this.folk.draw(px);
    for (const m of this.rocks) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const x = Math.round(m.x) + i, y = Math.round(m.y) + j;
      if (i * i + j * j <= 5 && x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = i * i + j * j <= 1 ? 0xffb0f0ff : 0xff3070e0;
    }
  }
}
const AWNINGS = [58, 138, 218];
