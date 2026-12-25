// What the player has done, kept in this browser. Everything here is best effort: with storage blocked, play still works.
import { LEVELS } from './levels';
import type { Level } from './game';

function read<T>(key: string, fallback: T): T {
  try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as T) }; } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked or full */ }
}

// ─── Puzzles ────────────────────────────────────────────────────
const PUZZLES = 'powderbox.puzzles';
/** This many unsolved puzzles are open at a time, so one hard one never blocks the way. */
const AHEAD = 3;

export const stars = (): Record<string, number> => read<Record<string, number>>(PUZZLES, {});
/** Keeps the best result. Returns true if this one is better than before. */
export function award(id: string, n: number): boolean {
  const all = stars();
  if ((all[id] ?? 0) >= n) return false;
  all[id] = n;
  write(PUZZLES, all);
  return true;
}
export function isOpen(index: number, got = stars()): boolean {
  const solved = LEVELS.filter((l) => got[l.id]).length;
  return index < solved + AHEAD || Boolean(got[LEVELS[index].id]);
}

// ─── Last Village ───────────────────────────────────────────────
const VILLAGE = 'powderbox.village';
export const bestVillage = (): number => read(VILLAGE, { best: 0 }).best;
export function finishVillage(survived: number): boolean {
  if (survived <= bestVillage()) return false;
  write(VILLAGE, { best: survived });
  return true;
}

// ─── Daily ──────────────────────────────────────────────────────
const DAILY = 'powderbox.daily';
export interface Daily { last: string; streak: number; best: number; ink: number; stars: number }
const NONE: Daily = { last: '', streak: 0, best: 0, ink: 0, stars: 0 };

/** The player's own calendar day, as 2026-12-25. */
export function dayKey(d = new Date()): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
const dayNumber = (key: string): number => Math.round(Date.parse(`${key}T00:00:00Z`) / 86_400_000);

/** The first puzzle is a tutorial, so it never comes up. Consecutive days always differ. */
export function dailyFor(key: string): { index: number; seed: number; mirror: boolean } {
  const n = dayNumber(key), pool = LEVELS.length - 1;
  // A stride with no factor in common with the pool visits every puzzle before one repeats.
  let stride = 7;
  while (gcd(stride, pool) !== 1) stride++;
  const round = Math.floor(n / pool);
  return { index: 1 + ((n * stride) % pool), seed: (n % 3) + 1, mirror: round % 2 === 1 };
}
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function daily(today = dayKey()): Daily {
  const d = read<Daily>(DAILY, NONE);
  // A missed day ends the streak.
  return d.last && dayNumber(today) - dayNumber(d.last) > 1 ? { ...d, streak: 0 } : d;
}
export function finishDaily(ink: number, got: number, today = dayKey()): Daily {
  const d = daily(today);
  if (d.last === today) {
    if (ink < d.ink) { d.ink = ink; d.stars = got; }
  } else {
    d.streak++;
    d.last = today; d.ink = ink; d.stars = got;
  }
  d.best = Math.max(d.best, d.streak);
  write(DAILY, d);
  return d;
}

/** The same puzzle seen in a mirror. */
export function mirrored(l: Level, w: number): Level {
  const flip = <T extends { x: number; w: number }>(r: T): T => ({ ...r, x: w - r.x - r.w });
  return {
    ...l,
    goals: l.goals.map((g) => ('zone' in g && g.zone ? { ...g, zone: flip(g.zone) } : g)),
    shut: l.shut?.map(flip),
    hatch: l.hatch && { ...l.hatch, x: w - 1 - l.hatch.x, dir: l.hatch.dir === 1 ? -1 : 1 },
    door: l.door && { ...l.door, x: w - 1 - l.door.x },
    build: (c) => { l.build(c); c.mirror(); },
  };
}
