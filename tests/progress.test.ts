import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/levels';
import { dailyFor, dayKey, mirrored } from '../src/progress';
import { GRID_W } from '../src/types';
import { play, type Move } from './play';
import { LIMIT, SOLUTIONS } from './solutions';

const day = (n: number): string => dayKey(new Date(2027, 0, 1 + n));

describe('daily puzzle', () => {
  it('is the same for the same day, differs from the day before, and gets round to every puzzle', () => {
    const picks = Array.from({ length: 60 }, (_, n) => dailyFor(day(n)));
    expect(dailyFor(day(5))).toEqual(picks[5]);
    for (let n = 1; n < picks.length; n++) expect(picks[n].index).not.toBe(picks[n - 1].index);
    expect(new Set(picks.map((p) => p.index)).size).toBe(LEVELS.length - 1);
    for (const p of picks) expect(p.index > 0 && p.index < LEVELS.length).toBe(true);
    expect(new Set(picks.map((p) => p.mirror)).size).toBe(2);
  });

  const flip = (m: Move): Move => ('gravity' in m ? m : { ...m, path: m.path.map((v, k) => (k % 2 ? v : GRID_W - 1 - v)) });
  for (const l of LEVELS.slice(1)) {
    it(`${l.id}: can be solved in the mirror too`, () => {
      const g = play(mirrored(l, GRID_W), SOLUTIONS[l.id].map(flip), LIMIT[l.id] ?? 45, 2);
      expect(g.state, JSON.stringify(g.status())).toBe('won');
    });
  }
});
