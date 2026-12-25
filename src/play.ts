// The games on the page: the menu of puzzles, the bar with goals and ink, the marks on the picture, and the result card.
import { zonesOf, type GameStatus, type Goal, type GoalStatus, type Level } from './game';
import { LEVELS } from './levels';
import { award, daily, dailyFor, dayKey, finishDaily, isOpen, mirrored, stars } from './progress';
import type { Sound } from './sound';
import { GRID_W, type WorkerInput } from './types';

const URL_LIVE = 'https://aieatassam.github.io/powder-box/';
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const starRow = (n: number): string => '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n);

/** What the page around the games does for them. */
export interface Host {
  send(msg: WorkerInput): void;
  sound: Sound;
  toast(text: string): void;
  /** Put the sandbox away (the first time) and hand the player this level's tools. `fresh` is false for another go. */
  enter(level: Level, fresh: boolean): void;
  /** Bring the sandbox back exactly as it was. */
  leave(): void;
}

export class Play {
  level: Level | null = null;
  /** The world stands still while the player reads what to do. */
  waiting = false;
  private index = 0;
  private today = '';
  private run = 0;
  private over = false;
  private hub = $<HTMLDialogElement>('hub');
  private card = $('card');

  constructor(private host: Host) {
    $('games').addEventListener('click', () => this.open());
    $('hub-close').addEventListener('click', () => this.hub.close());
    $('leave').addEventListener('click', () => this.leave());
    this.sync();
  }

  get choosing(): boolean { return this.hub.open; }
  /** True while drawing makes sense. */
  get live(): boolean { return this.level !== null && !this.waiting && !this.over; }

  // ─── Menu ─────────────────────────────────────────────────────
  open(): void {
    const got = stars(), sum = LEVELS.reduce((n, l) => n + (got[l.id] ?? 0), 0);
    $('star-count').textContent = `${sum} of ${LEVELS.length * 3} stars`;
    $('levels').replaceChildren(...LEVELS.map((l, i) => {
      const b = document.createElement('button'), open = isOpen(i, got), n = got[l.id] ?? 0;
      b.type = 'button';
      b.className = 'level';
      b.disabled = !open;
      b.append(span('level-no', String(i + 1)), span('level-name', open ? l.name : 'Locked'), span('stars', open ? starRow(n) : ''));
      b.setAttribute('aria-label', open ? `Puzzle ${i + 1}, ${l.name}, ${n} of 3 stars` : `Puzzle ${i + 1}, locked`);
      b.addEventListener('click', () => { this.hub.close(); this.start(i); });
      return b;
    }));
    const key = dayKey(), d = daily(key), pick = dailyFor(key), done = d.last === key;
    $('daily-name').textContent = LEVELS[pick.index].name;
    $('daily-note').textContent = done
      ? `Solved with ${d.ink} ink ${starRow(d.stars)}. Try to use less, or come back tomorrow.`
      : d.streak ? 'Solve it to keep your streak going.' : 'One puzzle a day, the same for everyone. Use as little ink as you can.';
    $('daily-streak').textContent = d.streak ? `${d.streak} day${d.streak === 1 ? '' : 's'} in a row` : '';
    $('daily').onclick = () => { this.hub.close(); this.startDaily(); };
    if (!this.hub.open) this.hub.showModal();
  }

  /** The number on the button in the top bar: whether today's puzzle is still to do. */
  private sync(): void { $('games').classList.toggle('has-news', daily().last !== dayKey()); }

  // ─── Playing ──────────────────────────────────────────────────
  start(index: number): void { this.index = index; this.today = ''; this.begin(LEVELS[index]); }

  startDaily(): void {
    this.today = dayKey();
    const d = dailyFor(this.today), l = LEVELS[d.index];
    this.index = d.index;
    this.begin(d.mirror ? mirrored(l, GRID_W) : l);
  }

  private begin(level: Level): void {
    this.level = level;
    document.body.classList.add('gaming');
    $('game-title').textContent = this.today ? `Daily: ${level.name}` : `${this.index + 1}. ${level.name}`;
    this.host.enter(level, true);
    this.marks(level);
    this.launch();
    this.waiting = true;
    this.show(level.name, '', level.brief, [['Start', () => this.go()]]);
  }

  private go(): void {
    this.waiting = false;
    this.card.hidden = true;
    this.host.sound.unlock();
  }

  /** Set the stage afresh. */
  private launch(): void {
    if (!this.level) return;
    this.over = false;
    this.run++;
    const d = this.today ? dailyFor(this.today) : null;
    this.host.send({ type: 'level', id: LEVELS[this.index].id, seed: d ? d.seed : 1 + (this.run % 3), mirror: d?.mirror ?? false, run: this.run });
  }

  retry(): void {
    if (!this.level) return;
    this.host.enter(this.level, false);
    this.launch();
    this.go();
  }

  leave(): void {
    if (!this.level) return;
    this.level = null;
    this.waiting = this.over = false;
    this.card.hidden = true;
    document.body.classList.remove('gaming');
    $('marks').replaceChildren();
    this.host.leave();
    this.sync();
  }

  /** Called with every frame that carries a game. */
  frame(s: GameStatus, run: number): void {
    const level = this.level;
    if (!level || run !== this.run) return; // a frame from the attempt before
    const goals = s.goals.map((g, k) => this.goal(level.goals[k], g));
    const text = goals.join(' · ') + (s.clock > 0 && level.goals.some((g) => 'secs' in g) ? ` · ${Math.ceil(s.clock)} s to go` : '');
    if ($('goals').textContent !== text) $('goals').textContent = text;
    $('goals').classList.toggle('is-done', s.goals.every((g) => g.done));
    $('ink-fill').style.width = `${(s.ink / level.ink) * 100}%`;
    $('ink-left').textContent = String(s.ink);
    $('ink-stars').textContent = starRow(s.stars);
    if (s.state !== 'play' && !this.over) this.finish(level, s);
  }

  private goal(g: Goal, s: GoalStatus): string {
    if (g.kind === 'clear') return g.n ? `${g.text}: ${s.have}, at most ${g.n}` : `${g.text}: ${s.have}`;
    if (g.kind === 'keepout') return `${g.text}: ${s.have}, at most ${g.n}`;
    if (g.kind === 'guard') return `${g.text}: ${s.have}, at least ${s.need}`;
    return `${g.text}: ${s.have} of ${s.need}`;
  }

  private finish(level: Level, s: GameStatus): void {
    this.over = true;
    const won = s.state === 'won';
    this.host.sound.chime(won);
    const again: Choice = ['Try again', () => this.retry()];
    if (!won) return this.show('Not this time', '', s.reason, [again, ['All puzzles', () => this.open()]]);
    const two = `${starRow(s.stars)}`, left = s.used - level.par[s.stars === 1 ? 1 : 0];
    const tip = s.stars === 3 ? `${s.used} ink used.` : `${s.used} ink used. ${left} less earns another star.`;
    if (this.today) {
      const d = finishDaily(s.used, s.stars, this.today);
      return this.show('Solved', two, `${tip} ${d.streak} day${d.streak === 1 ? '' : 's'} in a row.`, [['Share', () => void this.share(level, d.ink, d.stars, d.streak)], again]);
    }
    award(level.id, s.stars);
    const next = this.index + 1 < LEVELS.length;
    this.show(next ? 'Solved' : 'That was the last one', two, tip, [next ? ['Next puzzle', () => this.start(this.index + 1)] : ['All puzzles', () => this.open()], again]);
  }

  private async share(level: Level, ink: number, got: number, streak: number): Promise<void> {
    const text = `PowderBox daily, ${this.today}\n${level.name} ${starRow(got)} with ${ink} ink${streak > 1 ? `, ${streak} days in a row` : ''}\n${URL_LIVE}`;
    try {
      if (matchMedia('(pointer: coarse)').matches && 'share' in navigator) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); this.host.toast('Result copied. Paste it anywhere.'); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.host.toast('Sharing is blocked in this browser.');
    }
  }

  // ─── Drawing on the page ──────────────────────────────────────
  private show(title: string, got: string, text: string, choices: Choice[]): void {
    $('card-title').textContent = title;
    $('card-stars').textContent = got;
    $('card-stars').hidden = !got;
    $('card-text').textContent = text;
    $('card-actions').replaceChildren(...choices.map(([label, act], k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = k ? 'btn' : 'btn btn--go';
      b.textContent = label;
      b.addEventListener('click', act);
      return b;
    }));
    this.card.hidden = false;
    $('card-actions').querySelector('button')?.focus({ preventScroll: true });
  }

  /** Outlines the goals, and shades the parts of the picture where nothing may be drawn. */
  private marks(level: Level): void {
    const NS = 'http://www.w3.org/2000/svg';
    const box = (r: { x: number; y: number; w: number; h: number }, cls: string): SVGRectElement => {
      const n = document.createElementNS(NS, 'rect');
      for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h, class: cls })) n.setAttribute(k, String(v));
      return n;
    };
    const m = $('marks');
    m.innerHTML = '<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="hatch" width="1.4" height="6"/></pattern></defs>';
    m.append(...(level.shut ?? []).map((r) => box(r, 'shut')), ...zonesOf(level).map((r) => box(r, 'zone')));
    const at = (used: number): string => `${((level.ink - used) / level.ink) * 100}%`;
    $('ink-3').style.left = at(level.par[0]);
    $('ink-2').style.left = at(level.par[1]);
  }
}

type Choice = [label: string, act: () => void];
function span(cls: string, text: string): HTMLSpanElement {
  const n = document.createElement('span');
  n.className = cls;
  n.textContent = text;
  return n;
}
