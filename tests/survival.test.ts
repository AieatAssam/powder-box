import { describe, expect, it } from 'vitest';
import { ENTRIES } from '../src/book';
import { mulberry32 } from '../src/scenes';
import { Sim } from '../src/sim';
import { Village } from '../src/survival';
import { Element, GRID_H, GRID_W, REACTION_COUNT } from '../src/types';

const found = (seed: number): Village => new Village(new Sim(GRID_W, GRID_H, mulberry32(seed * 31)), seed);
const run = (v: Village, ticks: number): void => { for (let k = 0; k < ticks && v.phase !== 'over'; k++) { v.sim.step(); v.tick(); } };
/** Rounds survived when `build` prepares each one. */
function last(seed: number, build: (v: Village, round: number) => void, most = 15): number {
  const v = found(seed);
  while (v.phase !== 'over' && v.status().round <= most) {
    build(v, v.status().round);
    v.choose('go');
    while (v.phase === 'storm') run(v, 60);
    const gifts = v.status().gifts;
    if (v.phase === 'gift') v.choose((gifts.find((g) => g.id === 'ink') ?? gifts[0]).id);
  }
  return v.status().survived;
}
const roof = (v: Village, round: number): void => {
  const y = 112 - ((round - 1) % 4) * 8;
  for (const x of [160, 120, 200, 80, 240, 40, 280, 8, 312]) v.sim.paint(x - 20, y, x + 20, y, Element.WALL, 1);
};

describe('Last Village', () => {
  it('is peaceful until the player lets the storm come', () => {
    const v = found(1);
    run(v, 1800);
    expect(v.phase).toBe('build');
    expect(v.folk.list.length).toBe(8);
  });

  it('spends ink, refills it each round and hands out the chosen gift', () => {
    const v = found(2), full = v.status().full;
    v.sim.paint(100, 100, 200, 100, Element.WALL, 1);
    expect(v.status().ink).toBeLessThan(full);
    v.choose('ink'); // no gifts yet
    expect(v.phase).toBe('build');
    v.choose('go');
    run(v, 901);
    expect(v.phase).toBe('gift');
    const { gifts } = v.status();
    expect(new Set(gifts.map((g) => g.id)).size).toBe(3);
    expect(v.allows('wall')).toBeUndefined();
    v.choose(gifts[0].id);
    const s = v.status();
    expect([s.phase, s.round, s.survived, s.ink]).toEqual(['build', 2, 1, s.full]);
  });

  for (const seed of [1, 2]) {
    it(`always ends, and building helps (seed ${seed})`, () => {
      const idle = last(seed, () => {}, 12), built = last(seed, roof, 15);
      expect(idle).toBeLessThan(12);
      expect(built).toBeLessThan(15);
      expect(built).toBeGreaterThan(idle);
    }, 240_000);
  }
});

it('the book has an entry for every reaction', () => {
  expect(ENTRIES.length).toBe(REACTION_COUNT);
  expect(new Set(ENTRIES.map((e) => e[0])).size).toBe(REACTION_COUNT);
});
