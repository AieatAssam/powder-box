// Plays a level the way a person would: strokes with a brush, through the same engine calls the worker makes.
import { Game, type Level } from '../src/game';
import { mulberry32 } from '../src/scenes';
import { Sim } from '../src/sim';
import { BRUSH_SIZES, GRID_H, GRID_W, TOOLS } from '../src/types';

export interface Stroke {
  /** Second at which it starts. */
  at: number;
  tool: string;
  /** Brush index; the level's own if left out. */
  brush?: number;
  /** x, y, x, y... drawn as one stroke over about half a second. */
  path: number[];
  /** Seconds to keep pouring at the end of the path. */
  hold?: number;
}
export type Move = Stroke | { at: number; gravity: 1 | -1 };

export function start(level: Level, seed: number): Game {
  return new Game(new Sim(GRID_W, GRID_H, mulberry32(seed * 7919)), level, seed);
}

export function play(level: Level, moves: Move[], secs: number, seed = 1, each?: (g: Game, tick: number) => void): Game {
  const g = start(level, seed), sim = g.sim;
  // A puzzle with a plan stands still until its first strokes are drawn.
  if (level.plan) for (const m of moves) {
    if ('gravity' in m) continue;
    const size = BRUSH_SIZES[m.brush ?? level.brush], tool = TOOLS.find((q) => q.id === m.tool)!;
    for (let i = 0; i + 3 < m.path.length; i += 2) sim.paint(m.path[i], m.path[i + 1], m.path[i + 2], m.path[i + 3], tool.element, size - 1, tool.emit);
  }
  for (let t = 0; t < secs * 60 && g.state === 'play'; t++) {
    for (const m of moves) {
      const k = t - Math.round(m.at * 60);
      if ('gravity' in m) { if (k === 0 && level.gravity) sim.gravity = m.gravity; continue; }
      if (k < 0 || level.plan || !g.allows(m.tool)) continue;
      const size = BRUSH_SIZES[m.brush ?? level.brush], tool = TOOLS.find((q) => q.id === m.tool)!;
      const legs = m.path.length / 2 - 1, p = (i: number): [number, number] => [m.path[i * 2], m.path[i * 2 + 1]];
      if (tool.action === 'explode') { if (k === 0) { const r = size * 4 + 6; if (g.spend('explode', ...p(0), r)) sim.explode(...p(0), r); } continue; }
      if (k < legs) sim.paint(...p(k), ...p(k + 1), tool.element, size - 1, tool.emit);
      else if (k <= legs + (m.hold ?? 0) * 60) sim.paint(...p(legs), ...p(legs), tool.element, size - 1, tool.emit);
    }
    sim.step();
    g.tick();
    each?.(g, t);
  }
  return g;
}
