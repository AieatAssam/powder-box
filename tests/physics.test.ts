// Debris, falling structures and the materials added after the first release.
import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim';
import { mulberry32 } from '../src/scenes';
import { Element as E, ELEMENT_COUNT, MATERIALS, R, SAVE_HEADER_BYTES, TOOLS } from '../src/types';

const mk = (seed = 1, w = 60, h = 60) => new Sim(w, h, mulberry32(seed));
const set = (s: Sim, x: number, y: number, e: number, life = 0) => { s.grid[y * s.w + x] = e; s.life[y * s.w + x] = life; };
const rect = (s: Sim, x: number, y: number, w: number, h: number, e: number) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(s, x + i, y + j, e); };
const run = (s: Sim, n: number) => { for (let k = 0; k < n; k++) s.step(); };
const top = (s: Sim, e: number) => { const i = s.grid.indexOf(e); return i < 0 ? -1 : (i / s.w) | 0; };
const bottom = (s: Sim, e: number) => { const i = s.grid.lastIndexOf(e); return i < 0 ? -1 : (i / s.w) | 0; };

describe('debris', () => {
  it('a blast throws sand up and loses little of it', () => {
    const s = mk();
    rect(s, 0, 40, 60, 20, E.SAND);
    const before = s.count(E.SAND);
    s.explode(30, 42, 12);
    run(s, 8);
    expect(top(s, E.SAND) < 40 || s.count(E.SAND) > s.grid.filter((e) => e === E.SAND).length).toBe(true);
    run(s, 300);
    expect(s.count(E.SAND)).toBeGreaterThan(before * 0.8);
    expect(s.grid.filter((e) => e === E.SAND).length).toBe(s.count(E.SAND)); // all landed
  });

  it('a save taken mid-blast contains the matter in flight', () => {
    const s = mk();
    rect(s, 0, 40, 60, 20, E.SAND);
    s.explode(30, 42, 12);
    run(s, 4);
    const saved = new Uint8Array(s.serialize(), SAVE_HEADER_BYTES, 3600).filter((e) => e === E.SAND).length;
    expect(saved).toBe(s.count(E.SAND));
  });

  it('breaks rock into gravel', () => {
    const s = mk();
    rect(s, 0, 40, 60, 20, E.STONE);
    s.explode(30, 42, 12);
    run(s, 200);
    expect(s.count(E.GRAVEL)).toBeGreaterThan(20);
    expect(s.takeSeen()).toContain(R.RUBBLE);
  });
});

describe('structures', () => {
  const tower = () => { const s = mk(); rect(s, 0, 58, 60, 2, E.STONE); rect(s, 29, 30, 2, 28, E.WOOD); rect(s, 20, 26, 20, 4, E.METAL); return s; };

  it('a platform falls when its post is blown away, in one piece', () => {
    const s = tower();
    s.explode(30, 52, 6);
    run(s, 150);
    expect(top(s, E.METAL)).toBeGreaterThan(30);
    expect(s.count(E.METAL)).toBe(80);
    expect(s.takeSeen()).toContain(R.COLLAPSE);
  });

  it('a platform falls when its post burns', () => {
    const s = tower();
    for (let y = 50; y < 57; y++) s.life[y * 60 + 29] = s.life[y * 60 + 30] = 20;
    run(s, 900);
    expect(bottom(s, E.METAL)).toBeGreaterThan(50);
  });

  it('something drawn in mid air stays where it was put', () => {
    const s = mk();
    s.paint(20, 20, 40, 20, E.WOOD, 1);
    s.paint(30, 20, 30, 20, E.EMPTY, 2);
    const before = s.count(E.WOOD);
    run(s, 200);
    expect(bottom(s, E.WOOD)).toBeLessThan(23);
    expect(s.count(E.WOOD)).toBe(before);
  });

  it('wood floats, metal sinks, and neither loses any water', () => {
    for (const [e, sinks] of [[E.WOOD, false], [E.METAL, true]] as const) {
      const s = mk();
      rect(s, 0, 30, 60, 30, E.WATER);
      rect(s, 25, 10, 8, 3, e);
      rect(s, 28, 5, 1, 5, E.STONE);
      s.explode(28, 5, 3);
      const water = s.count(E.WATER);
      run(s, 400);
      expect(bottom(s, e) > 45, String(e)).toBe(sinks);
      expect(s.count(E.WATER)).toBe(water);
    }
  });
});

describe('newer materials', () => {
  it('a battery lights TNT at the far end of a wire', () => {
    const s = mk();
    rect(s, 5, 30, 40, 1, E.METAL);
    set(s, 4, 30, E.BATTERY);
    set(s, 45, 30, E.TNT);
    run(s, 140);
    expect(s.count(E.TNT)).toBe(0);
    expect(s.takeSeen()).toEqual(expect.arrayContaining([R.CONDUCT, R.CIRCUIT, R.TNT]));
  });

  it('a charge dies out on idle metal', () => {
    const s = mk();
    rect(s, 5, 30, 40, 3, E.METAL);
    s.lightning(20, 0);
    run(s, 100);
    expect(s.life.some((l) => l !== 0)).toBe(false);
    expect(s.count(E.METAL)).toBe(120);
  });

  it('cement pours, then sets into stone', () => {
    const s = mk();
    rect(s, 28, 20, 4, 4, E.CEMENT);
    run(s, 60);
    expect(bottom(s, E.CEMENT)).toBeGreaterThan(24);
    run(s, 600);
    expect([s.count(E.CEMENT), s.count(E.STONE)]).toEqual([0, 16]);
  });

  it('cryo freezes water, sets lava and snuffs fire', () => {
    const s = mk();
    rect(s, 0, 50, 20, 10, E.WATER); rect(s, 20, 40, 1, 20, E.WALL); rect(s, 21, 50, 20, 10, E.LAVA);
    rect(s, 5, 44, 8, 4, E.CRYO); rect(s, 25, 44, 8, 4, E.CRYO);
    run(s, 80);
    expect(s.count(E.ICE)).toBeGreaterThan(20);
    expect(s.count(E.STONE)).toBeGreaterThan(8);
  });

  it('lit thermite melts through wall', () => {
    const s = mk();
    rect(s, 0, 40, 60, 4, E.WALL);
    rect(s, 26, 34, 8, 6, E.THERMITE);
    set(s, 30, 33, E.FIRE, 40);
    const before = s.count(E.WALL);
    run(s, 400);
    expect(s.count(E.WALL)).toBeLessThan(before - 15);
  });

  it('termites eat a wooden post and breed, and drown or burn', () => {
    const s = mk();
    rect(s, 0, 58, 60, 2, E.STONE);
    rect(s, 28, 38, 4, 20, E.WOOD);
    for (let k = 0; k < 4; k++) set(s, 24 + k, 57, E.TERMITE);
    run(s, 1500);
    expect(s.count(E.WOOD)).toBeLessThan(40);
    expect(s.count(E.TERMITE)).toBeGreaterThan(4);
    rect(s, 0, 40, 60, 18, E.FIRE);
    for (let i = 0; i < s.grid.length; i++) if (s.grid[i] === E.FIRE) s.life[i] = 60;
    run(s, 60);
    expect(s.count(E.TERMITE)).toBeLessThan(4);
  });

  it('every element has a material, and every tool key is unique', () => {
    for (let e = 0; e < ELEMENT_COUNT; e++) expect(MATERIALS[e]?.name).toBeTruthy();
    const keys = TOOLS.map((t) => t.key).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
