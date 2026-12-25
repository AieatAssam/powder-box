import { describe, expect, it } from 'vitest';
import { Clock } from '../src/clock';

/** Total ticks over one second of frames at `hz`. */
function second(hz: number, speed = 1): number {
  const c = new Clock();
  let n = 0;
  for (let f = 0; f < hz; f++) n += c.ticks((f * 1000) / hz, speed);
  return n;
}

describe('clock', () => {
  it('runs about 60 ticks a second whatever the refresh rate', () => {
    for (const hz of [30, 60, 90, 120, 144]) expect(Math.abs(second(hz) - 60), `${hz} Hz`).toBeLessThanOrEqual(2);
  });
  it('gives a 60 Hz screen exactly one tick a frame despite jitter', () => {
    const c = new Clock();
    for (let f = 0; f < 200; f++) expect(c.ticks(f * 16.67 + (f % 2), 1)).toBe(1);
  });
  it('multiplies by speed and drops work after a long stall', () => {
    expect(second(60, 4)).toBe(240);
    const c = new Clock();
    c.ticks(0, 1);
    expect(c.ticks(60_000, 1)).toBeLessThanOrEqual(2);
    expect(c.ticks(60_016.67, 1)).toBeLessThanOrEqual(2);
  });
});
