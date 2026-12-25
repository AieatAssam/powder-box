// The games on the page: the menu of puzzles, the bar with goals and ink, the marks on the picture, and the result card.
import { zonesOf, type GameStatus, type Goal, type GoalStatus, type Level } from './game';
import { LEVELS } from './levels';
import { award, bestVillage, daily, dailyFor, dayKey, finishDaily, finishVillage, isOpen, mirrored, stars } from './progress';
import { DISASTERS, type VillageStatus } from './survival';
import type { Sound } from './sound';
import { GRID_W, REACTION_COUNT, type WorkerInput } from './types';

const URL_LIVE = 'https://aieatassam.github.io/powder-box/';
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const days = (n: number): string => `${n} day${n === 1 ? '' : 's'} in a row`;
const rounds = (n: number): string => `${n} round${n === 1 ? '' : 's'}`;
/** The village has no goals or ink marks of its own; it only borrows a puzzle's name, tools and brush. */
const VILLAGE: Level = {
  id: 'village', name: 'Last Village', sky: 'dusk', tools: ['wall', 'water', 'eraser'], ink: 1, par: [0, 0], brush: 1, goals: [],
  brief: 'Eight people, and the sky is falling. Build cover for as long as you like, then let the next disaster come. Every round is worse than the last.',
  build: () => {},
};
const starRow = (n: number): string => '★★★'.slice(0, n) + '☆☆☆'.slice(0, 3 - n);

/** What the page around the games does for them. */
export interface Host {
  send(msg: WorkerInput): void;
  sound: Sound;
  toast(text: string): void;
  /** Put the sandbox away (the first time) and hand the player this level's tools. `fresh` is false for another go. */
  enter(level: Level, fresh: boolean): void;
  /** The player's tools have changed: show these. */
  retool(tools: string[]): void;
  found(): number;
  openBook(): void;
  hint(title: string, text: string): void;
  /** Bring the sandbox back exactly as it was. */
  leave(): void;
}

export class Play {
  level: Level | null = null;
  /** The world stands still while the player reads what to do. */
  waiting = false;
  /** The world stands still while the player draws the first strokes of a puzzle that needs a plan. */
  planning = false;
  /** Ink left, as of the last frame. */
  ink = 0;
  private index = 0;
  private today = '';
  private run = 0;
  private over = false;
  private village = false;
  private phase = '';
  private round = 0;
  private hub = $<HTMLDialogElement>('hub');
  private card = $('card');

  constructor(private host: Host) {
    $('games').addEventListener('click', () => this.open());
    $('hub-close').addEventListener('click', () => this.hub.close());
    $('leave').addEventListener('click', () => this.leave());
    $('go').addEventListener('click', () => this.letGo());
    this.sync();
  }

  get choosing(): boolean { return this.hub.open; }
  /** True while drawing makes sense. */
  get live(): boolean { return this.level !== null && !this.waiting && !this.over && this.phase !== 'gift'; }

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
    $('daily-streak').textContent = d.streak ? days(d.streak) : '';
    $('daily').onclick = () => { this.hub.close(); this.startDaily(); };
    $('book-count').textContent = `${this.host.found()} of ${REACTION_COUNT}`;
    $('book-link').onclick = () => { this.hub.close(); this.host.openBook(); };
    const best = bestVillage();
    $('village-best').textContent = best ? `Best: ${rounds(best)}` : '';
    $('village').onclick = () => { this.hub.close(); this.startVillage(); };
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

  startVillage(): void {
    this.today = '';
    this.begin({ ...VILLAGE });
  }

  private begin(level: Level): void {
    this.level = level;
    this.village = level.id === 'village';
    document.body.classList.toggle('village', this.village);
    document.body.classList.add('gaming');
    $('game-title').textContent = this.village ? level.name : this.today ? `Daily: ${level.name}` : `${this.index + 1}. ${level.name}`;
    this.host.enter(level, true);
    this.marks(level);
    this.launch();
    this.waiting = true;
    this.show(level.name, '', level.plan ? `${level.brief} Take your time: nothing moves until you press Let it come.` : level.brief, [['Start', () => this.go()]]);
  }

  private go(): void {
    this.waiting = false;
    this.card.hidden = true;
    this.host.sound.unlock();
  }

  /** Time starts, or the next disaster does. */
  letGo(): void {
    if (this.village) return this.host.send({ type: 'choose', id: 'go' });
    this.plan(false);
  }
  private plan(on: boolean): void {
    this.planning = on;
    document.body.classList.toggle('planning', on);
    if (on) $<HTMLButtonElement>('go').disabled = false;
  }

  /** Set the stage afresh. */
  private launch(): void {
    if (!this.level) return;
    this.over = false;
    this.run++;
    this.phase = '';
    this.round = 0;
    this.plan(this.level.plan ?? false);
    if (this.village) { this.host.send({ type: 'survive', seed: Math.floor(Math.random() * 2 ** 31), run: this.run }); return; }
    const d = this.today ? dailyFor(this.today) : null;
    this.host.send({ type: 'level', id: LEVELS[this.index].id, seed: d ? d.seed : 1 + (this.run % 3), mirror: d?.mirror ?? false, run: this.run });
  }

  retry(): void {
    // A village is not thrown away by a stray key press.
    if (!this.level || (this.village && !this.over)) return;
    if (this.village) this.level.tools = [...VILLAGE.tools];
    this.host.enter(this.level, false);
    this.launch();
    this.go();
  }

  leave(): void {
    if (!this.level) return;
    this.level = null;
    this.waiting = this.over = this.village = false;
    this.phase = '';
    this.plan(false);
    this.card.hidden = true;
    document.body.classList.remove('gaming', 'village');
    $('marks').replaceChildren();
    this.host.leave();
    this.sync();
  }

  /** Called with every frame that carries a game. */
  frame(s: GameStatus, run: number): void {
    const level = this.level;
    if (!level || run !== this.run) return; // a frame from the attempt before
    this.ink = s.ink;
    const goals = s.goals.map((g, k) => this.goal(level.goals[k], g));
    const text = goals.join(' · ') + (s.clock > 0 && level.goals.some((g) => 'secs' in g) ? ` · ${Math.ceil(s.clock)} s to go` : '');
    if ($('goals').textContent !== text) $('goals').textContent = text;
    $('goals').classList.toggle('is-done', s.goals.every((g) => g.done));
    $('ink-fill').style.width = `${(s.ink / level.ink) * 100}%`;
    $('ink-left').textContent = String(s.ink);
    $('ink-stars').textContent = starRow(s.stars);
    if (s.state !== 'play' && !this.over) this.finish(level, s);
  }

  /** The same for the village. */
  frameVillage(v: VillageStatus, run: number): void {
    const level = this.level;
    if (!level || run !== this.run) return;
    const names = v.next.map((k) => DISASTERS[k].name).join(' and ');
    const people = `${v.people} ${v.people === 1 ? 'person' : 'people'}`;
    const text = v.phase === 'storm' ? `${names}, ${v.clock} s to go · ${people}` : v.phase === 'gift' ? `Round ${v.round} survived · ${people}` : `Round ${v.round}: ${names} · ${people}`;
    if ($('goals').textContent !== text) $('goals').textContent = text;
    $('goals').classList.remove('is-done');
    $('ink-fill').style.width = `${(v.ink / v.full) * 100}%`;
    $('ink-left').textContent = String(v.ink);
    $('ink-stars').textContent = '';
    if (v.tools.join() !== level.tools.join()) { level.tools = [...v.tools]; this.host.retool(level.tools); }
    if (v.phase === this.phase && v.round === this.round) return;
    this.phase = v.phase;
    this.round = v.round;
    $<HTMLButtonElement>('go').disabled = v.phase !== 'build';
    if (v.phase === 'build') this.host.hint(`Next: ${names}.`, v.next.map((k) => DISASTERS[k].advice).join(' '));
    if (v.phase === 'gift') {
      this.host.sound.chime(true);
      this.show(`Round ${v.round} survived`, '', `${people} left. Pick one for the next round.`,
        v.gifts.map((g): Choice => [g.name, () => { this.card.hidden = true; this.host.send({ type: 'choose', id: g.id }); }, g.text]));
    }
    if (v.phase === 'over') {
      this.over = true;
      this.host.sound.chime(false);
      const record = finishVillage(v.survived);
      this.show('The village is gone', '', `You kept it going for ${rounds(v.survived)}. ${record ? 'That is your best yet.' : `Your best is ${rounds(bestVillage())}.`}`,
        [['Start again', () => this.retry()], ['All games', () => this.open()]]);
    }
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
    if (!won) return this.show('Not this time', '', s.reason, [again, ['All games', () => this.open()]]);
    const two = `${starRow(s.stars)}`, left = s.used - level.par[s.stars === 1 ? 1 : 0];
    const tip = s.stars === 3 ? `${s.used} ink used.` : `${s.used} ink used. ${left} less earns another star.`;
    if (this.today) {
      const d = finishDaily(s.used, s.stars, this.today);
      return this.show('Solved', two, `${tip} ${days(d.streak)}.`, [['Share', () => void this.share(level, d.ink, d.stars, d.streak)], again]);
    }
    award(level.id, s.stars);
    const next = this.index + 1 < LEVELS.length;
    this.show(next ? 'Solved' : 'That was the last one', two, tip, [next ? ['Next puzzle', () => this.start(this.index + 1)] : ['All games', () => this.open()], again]);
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
    $('card-actions').replaceChildren(...choices.map(([label, act, note], k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = note ? 'gift' : k ? 'btn' : 'btn btn--go';
      b.textContent = label;
      if (note) b.append(span('gift-note', note));
      b.addEventListener('click', act);
      return b;
    }));
    this.card.hidden = false;
    $('card-actions').classList.toggle('is-list', choices.some((c) => c[2]));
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

type Choice = [label: string, act: () => void, note?: string];
function span(cls: string, text: string): HTMLSpanElement {
  const n = document.createElement('span');
  n.className = cls;
  n.textContent = text;
  return n;
}
