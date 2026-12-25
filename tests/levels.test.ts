import { describe, expect, it } from 'vitest';
import { zonesOf } from '../src/game';
import { LEVELS } from '../src/levels';
import { GRID_H, GRID_W, TOOLS } from '../src/types';
import { play } from './play';
import { LIMIT, SOLUTIONS } from './solutions';

describe('levels', () => {
  it('are well formed', () => {
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    for (const l of LEVELS) {
      for (const t of l.tools) expect(TOOLS.some((q) => q.id === t), `${l.id}: ${t}`).toBe(true);
      expect(l.par[0] < l.par[1] && l.par[1] < l.ink, l.id).toBe(true);
      for (const z of zonesOf(l)) expect(z.x >= 0 && z.y >= 0 && z.x + z.w <= GRID_W && z.y + z.h <= GRID_H, l.id).toBe(true);
    }
  });
  const only = process.env.LEVEL;
  for (const l of LEVELS.filter((q) => !only || only.split(',').includes(q.id))) {
    it(`${l.id}: doing nothing does not win`, () => {
      const g = play(l, [], 45);
      expect(g.state).not.toBe('won');
    });
    it(`${l.id}: can be solved, whatever the dice say`, () => {
      const out = [1, 2, 3].map((seed) => {
        let t = 0;
        const g = play(l, SOLUTIONS[l.id], LIMIT[l.id] ?? 45, seed, (_, k) => { t = k; });
        const s = g.status();
        return { state: s.state, reason: s.reason, used: s.used, stars: s.stars, secs: Math.round(t / 60), goals: s.goals.map((q) => `${q.have}/${q.need}`).join(' '), saved: g.folk.lost };
      });
      if (process.env.SHOW) console.log(l.id, JSON.stringify(out));
      expect(out.map((o) => o.state), JSON.stringify(out)).toEqual(['won', 'won', 'won']);
    });
  }
  it('says so when the ink left cannot buy the smallest bomb', () => {
    const l = LEVELS.find((q) => q.id === 'blast-door')!;
    const g = play(l, [1, 1.5, 2, 2.5].map((at) => ({ at, tool: 'explode', path: [140, 100] })), 60);
    expect([g.state, g.status().reason]).toEqual(['lost', 'Out of ink.']);
  });
});
