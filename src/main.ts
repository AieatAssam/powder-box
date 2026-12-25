import {
  BRUSH_SIZES, Element, GRID_H, GRID_W, MATERIALS, SAVE_HEADER_BYTES, SAVE_MAGIC, TOOLS,
  type FrameMessage, type Gravity, type ToolDef, type Wind, type WorkerInput, type WorkerOutput,
} from './types';
import { SCENES } from './scenes';
import { Book, ENTRIES } from './book';
import { Clock } from './clock';
import { costOf } from './game';
import { Play } from './play';
import { Shake } from './shake';
import { Sound } from './sound';
import { View, clamp, type Cell } from './view';

// ─── Constants ──────────────────────────────────────────────────
const UNDO_LIMIT = 20;
const AUTOSAVE_KEY = 'powderbox.autosave';
const FORCES_KEY = 'powderbox.forces';
const SCENE_KEY = 'powderbox.scene';
const FIRST_SCENE = 'Powder Keg';
const SPEEDS = [1, 2, 4];
const POUR_MS = 15;
const QUICK_SLOTS = 7;
const AUTOSAVE_MS = 10_000;
/** A reaction this soon after a press is the player's own doing. */
const CREDIT_MS = 8000;
const RECORD_MS = 30_000;
const RECORD_TYPES = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
const WIND: [Wind, string][] = [[0, 'No wind'], [1, 'Wind right'], [-1, 'Wind left'], [2, 'Gusts']];
/** Hand-drawn icons for the tools that have no material colour. Keyed by tool id. */
const GLYPHS: Record<string, string> = {
  explode: '<circle cx="11" cy="14" r="6.5"/><path d="M15.5 9.5 19 5.5"/><path d="M17.5 3.5H20v2.5"/>',
  lightning: '<path d="M13.5 2 5 13.5h6L9.5 22 19 10h-6z"/>',
  eraser: '<rect x="4" y="4" width="16" height="16" rx="3" stroke-dasharray="3 2.5"/>',
};

// ─── State ──────────────────────────────────────────────────────
/** A press in progress. `tool` is the eraser while the right button is held. */
interface Hold { id: number; cell: Cell; tool: ToolDef; lastStrike: number; lastPour: number }

const state = {
  tool: TOOLS[0],
  sizeIndex: 2,
  speed: 1,
  paused: false,
  stepOnce: false,
  windIndex: 0,
  gravity: 1 as Gravity,
  sceneIndex: -1,
  genToken: 0,
  sceneBusy: false,
  awaiting: false,
  frame: null as FrameMessage | null,
  hold: null as Hold | null,
  cursor: null as Cell | null,
  recent: [] as string[],
  tab: 'Powders',
};

// ─── DOM ────────────────────────────────────────────────────────
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
const stage = $('stage');
const ring = $('brush-ring');
const picker = $('scene-picker');
const menu = $('menu');
const coach = $('coach');
const sceneMenu = $<HTMLDivElement>('scene-menu');
const sceneGrid = $('scene-grid');
const undoBtn = $<HTMLButtonElement>('undo');
const recordBtn = $<HTMLButtonElement>('record');
const fileInput = $<HTMLInputElement>('file-input');
const help = $<HTMLDialogElement>('help');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, cls = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

const sound = new Sound();
const shake = new Shake(canvas);

// ─── Worker ─────────────────────────────────────────────────────
const worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), { type: 'module' });
const send = (msg: WorkerInput, transfer: Transferable[] = []): void => worker.postMessage(msg, transfer);

/** Resolvers for `saveState` replies, in request order. */
const stateWaiters: ((data: ArrayBuffer) => void)[] = [];

function requestState(): Promise<ArrayBuffer> {
  return new Promise((resolve) => {
    stateWaiters.push(resolve);
    send({ type: 'saveState' });
  });
}

function onWorker(msg: WorkerOutput): void {
  if (msg.type === 'picked') {
    const tool = TOOLS.find((t) => t.element === msg.element && t.action === 'paint' && (!t.emit || t.emit === msg.life));
    if (tool && tool.element !== Element.EMPTY) selectTool(tool);
    return;
  }
  if (msg.type === 'state') {
    stateWaiters.shift()?.(msg.data);
    return;
  }
  state.awaiting = false;
  state.frame = msg;
  if (msg.game && msg.run !== undefined) play.frame(msg.game, msg.run);
  if (msg.village && msg.run !== undefined) play.frameVillage(msg.village, msg.run);
  sound.play(msg.effects, !state.paused && !play.waiting);
  // Only what the player set off counts: a volcano left alone fills no pages.
  if (performance.now() - lastPress < CREDIT_MS) for (const n of book.see(msg.seen)) announce(n);
  if (msg.effects.boom) shake.kick(msg.effects.boom);
  if (msg.sceneGenToken !== undefined && msg.sceneGenToken === state.genToken) {
    state.sceneBusy = false;
  }
}

worker.addEventListener('message', (e: MessageEvent<WorkerOutput>) => onWorker(e.data));
worker.addEventListener('error', () => toast('The simulation stopped. Reload the page to start it again.'));

// ─── Undo ───────────────────────────────────────────────────────
const undoStack: { world: ArrayBuffer; scene: number }[] = [];

/** Snapshot the grid before a destructive action. The worker answers in order, so the snapshot precedes it. */
function pushUndo(): void {
  if (play.level) return;
  const scene = state.sceneIndex;
  void requestState().then((world) => {
    undoStack.push({ world, scene });
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
    undoBtn.disabled = false;
  });
}

function undo(): void {
  if (play.level) return;
  const last = undoStack.pop();
  if (!last) return;
  send({ type: 'loadState', data: last.world });
  if (last.scene !== state.sceneIndex) adopt(last.scene);
  undoBtn.disabled = undoStack.length === 0;
  saveSoon();
}

/** Puts the page in line with a world that did not come from the scene on show: its name, sky and tools. -1 is no scene at all. */
function adopt(index: number): void {
  const scene = SCENES[index];
  state.sceneIndex = index;
  keepScene();
  coach.hidden = true;
  send({ type: 'sky', name: scene?.sky ?? 'night' });
  state.recent = [];
  syncQuick();
  if (scene) setHint(scene.name, scene.description);
  syncScenes();
  syncControls();
}

// ─── Painting ───────────────────────────────────────────────────
const eraser = TOOLS.find((t) => t.id === 'eraser') as ToolDef;
const view = new View($('stage-wrap'), stage, canvas, () => {
  $('zoom-reset').hidden = view.zoom === 1;
  if (state.cursor) placeRing(state.cursor);
});

function paintBetween(from: Cell, to: Cell, tool: ToolDef): void {
  send({
    type: 'paint', tool: tool.id, x0: from.x, y0: from.y, x1: to.x, y1: to.y,
    element: tool.element, radius: BRUSH_SIZES[state.sizeIndex] - 1, emit: tool.emit,
  });
}

function strike(c: Cell): void {
  send({ type: 'lightning', x: c.x, y: c.y });
}

function blast(c: Cell): void {
  const radius = BRUSH_SIZES[state.sizeIndex] * 4 + 6;
  if (play.level && costOf('explode', radius) > play.ink) return toast('Not enough ink for a bomb this big. Try a smaller brush.');
  send({ type: 'explode', x: c.x, y: c.y, radius });
}

/** Keep material pouring while the pointer is held still; lightning repeats about six times a second. */
function pour(now: number): void {
  const hold = state.hold;
  if (!hold) return;
  if (hold.tool.action === 'paint' && now - hold.lastPour >= POUR_MS) {
    hold.lastPour = lastPress = now;
    paintBetween(hold.cell, hold.cell, hold.tool);
  } else if (hold.tool.action === 'lightning' && now - hold.lastStrike > 160) {
    hold.lastStrike = now;
    strike(hold.cell);
  }
}

function placeRing(c: Cell): void {
  state.cursor = c;
  const d = (2 * (BRUSH_SIZES[state.sizeIndex] - 1) + 1) * view.scale;
  ring.style.width = `${d}px`;
  ring.style.height = `${d}px`;
  ring.style.transform = `translate(${(c.x + 0.5) * view.scale - d / 2}px, ${(c.y + 0.5) * view.scale - d / 2}px)`;
}

function beginStroke(id: number, c: Cell, tool: ToolDef): void {
  if (play.level && !play.live) return;
  const now = performance.now();
  lastPress = now;
  coach.hidden = true;
  sound.unlock();
  pushUndo();
  state.hold = { id, cell: c, tool, lastStrike: now, lastPour: now };
  if (tool.action === 'explode') blast(c);
  else if (tool.action === 'lightning') strike(c);
  else paintBetween(c, c, tool);
}

/** Fingers on the canvas. One draws, two zoom and pan. */
const touches = new Map<number, { x: number; y: number }>();
/** A finger that has just landed: it starts drawing after a moment, unless a second finger turns it into a pinch. */
let landing: { id: number; cell: Cell; timer: number } | null = null;

function land(): void {
  if (!landing) return;
  clearTimeout(landing.timer);
  const { id, cell } = landing;
  landing = null;
  beginStroke(id, cell, state.tool);
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  const c = view.cellAt(e);
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) {
      landing = { id: e.pointerId, cell: c, timer: window.setTimeout(land, 60) };
    } else {
      if (landing) clearTimeout(landing.timer);
      landing = null;
      state.hold = null;
      ring.hidden = true;
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        view.startPinch(a, b);
      }
      return;
    }
  } else if (e.button === 1) {
    if (!play.level) send({ type: 'pick', x: c.x, y: c.y });
    return;
  } else {
    if (e.button === 2 && play.level && !play.level.tools.includes('eraser')) return;
    beginStroke(e.pointerId, c, e.button === 2 ? eraser : state.tool);
  }
  ring.hidden = false;
  placeRing(c);
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size >= 2) {
      const [a, b] = [...touches.values()];
      view.movePinch(a, b);
      return;
    }
  }
  const c = view.cellAt(e);
  const hold = state.hold;
  if (e.pointerType !== 'touch' || hold || landing) {
    ring.hidden = false;
    placeRing(c);
  }
  if (!hold || hold.id !== e.pointerId) return;
  if (hold.tool.action === 'paint') {
    // Coalesced points keep a fast curve round instead of cutting its corners.
    const points = e.getCoalescedEvents?.() ?? [];
    for (const p of points.length ? points : [e]) {
      const next = view.cellAt(p);
      paintBetween(hold.cell, next, hold.tool);
      hold.cell = next;
    }
    hold.lastPour = performance.now();
  }
  hold.cell = c;
});

function release(e: PointerEvent): void {
  if (landing?.id === e.pointerId) {
    if (e.type === 'pointerup') land();
    else { clearTimeout(landing.timer); landing = null; }
  }
  if (state.hold?.id === e.pointerId) { state.hold = null; saveSoon(); }
  if (e.pointerType === 'touch') {
    touches.delete(e.pointerId);
    if (touches.size < 2) view.endPinch();
    ring.hidden = true;
  }
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => {
  if (!state.hold) { ring.hidden = true; state.cursor = null; }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

let wheelDelta = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey) { // a trackpad pinch arrives as ctrl + wheel
    view.zoomBy(Math.exp(-e.deltaY / 120), { x: e.clientX, y: e.clientY });
    return;
  }
  wheelDelta += e.deltaY;
  if (Math.abs(wheelDelta) < 40) return;
  resizeBrush(wheelDelta < 0 ? 1 : -1);
  wheelDelta = 0;
}, { passive: false });

new ResizeObserver(() => view.fit()).observe($('stage-wrap'));

// ─── Controls ───────────────────────────────────────────────────
function setHint(title: string, body: string, key?: string): void {
  const text = document.createElement('span');
  text.className = 'hint-text';
  text.append(el('strong', title), ` ${body}`);
  $('hint').replaceChildren(text, ...(key ? [el('kbd', key)] : []));
}
const hintTool = (tool: ToolDef): void => setHint(tool.name, tool.hint, tool.key);
/** What a game wants the player to keep in mind. It gives way to a tool's hint only while the pointer is on that tool. */
let brief: [string, string] | null = null;
const restHint = (): void => (brief ? setHint(...brief) : hintTool(state.tool));

function selectTool(tool: ToolDef): void {
  if (play.level && !play.level.tools.includes(tool.id)) return;
  state.tool = tool;
  if (!state.recent.includes(tool.id)) state.recent = [tool.id, ...state.recent].slice(0, QUICK_SLOTS);
  restHint();
  syncQuick();
  syncControls();
}

function setBrush(index: number): void {
  state.sizeIndex = clamp(index, 0, BRUSH_SIZES.length - 1);
  for (const [i, b] of [...$('brush').children].entries()) b.setAttribute('aria-pressed', String(i === state.sizeIndex));
  if (state.cursor) placeRing(state.cursor);
}
const resizeBrush = (step: number): void => setBrush(state.sizeIndex + step);

function togglePause(): void {
  if (play.level && !play.live) return;
  if (play.planning) return play.letGo();
  state.paused = !state.paused;
  state.stepOnce = false;
  syncControls();
}

function step(): void {
  if (state.paused) state.stepOnce = true;
}

function cycleSpeed(): void {
  state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length];
  syncControls();
}

function cycleWind(): void {
  if (play.level) return;
  state.windIndex = (state.windIndex + 1) % WIND.length;
  send({ type: 'wind', direction: WIND[state.windIndex][0] });
  keepForces();
  syncControls();
}

function flipGravity(): void {
  if (play.level && !(play.level.gravity && play.live)) return;
  state.gravity = state.gravity === 1 ? -1 : 1;
  send({ type: 'gravity', direction: state.gravity });
  if (!play.level) keepForces();
  syncControls();
}

function keepForces(): void {
  try { localStorage.setItem(FORCES_KEY, JSON.stringify([state.gravity, state.windIndex])); } catch { /* best effort */ }
}
function restoreForces(): void {
  try {
    const [g, w] = JSON.parse(localStorage.getItem(FORCES_KEY) ?? '[1,0]') as number[];
    state.gravity = g === -1 ? -1 : 1;
    state.windIndex = WIND[w] ? w : 0;
  } catch { /* the usual ones will do */ }
  send({ type: 'gravity', direction: state.gravity });
  send({ type: 'wind', direction: WIND[state.windIndex][0] });
  syncControls();
}

function clearCanvas(): void {
  if (play.level) return;
  pushUndo();
  coach.hidden = true;
  send({ type: 'clear' });
  saveSoon();
}

function syncControls(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tool')) {
    b.setAttribute('aria-pressed', String(b.dataset.tool === state.tool.id));
  }
  $('play-label').textContent = state.paused ? 'Play' : 'Pause';
  $('play-icon').setAttribute('d', state.paused ? 'M7 4l13 8-13 8z' : 'M8 5v14M16 5v14');
  $('step').hidden = !state.paused;
  $('speed-label').textContent = `Speed ${state.speed}x`;
  $('speed').setAttribute('aria-pressed', String(state.speed > 1));
  $('wind-label').textContent = WIND[state.windIndex][1];
  $('wind').setAttribute('aria-pressed', String(state.windIndex !== 0));
  $('gravity').setAttribute('aria-pressed', String(state.gravity === -1));
  $('gravity').setAttribute('aria-label', `Gravity pulls ${state.gravity === 1 ? 'down' : 'up'}`);
  $('gravity-icon').style.rotate = state.gravity === 1 ? '' : '180deg';
  $('sound').textContent = sound.on ? 'Sound on' : 'Sound off';
  $('state-badge').hidden = !state.paused;
}

// ─── Scenes ─────────────────────────────────────────────────────
/** Opens a scene's guidance: its best tools up front, the first one in hand, and a pointer to where to use it. */
function guide(index: number): void {
  const scene = SCENES[index];
  state.recent = [];
  selectTool(TOOLS.find((t) => t.id === scene.tools[0]) as ToolDef);
  setHint(scene.name, scene.description);
  $('coach-text').textContent = scene.spot.text;
  coach.style.left = `${(scene.spot.x / GRID_W) * 100}%`;
  coach.style.top = `${(scene.spot.y / GRID_H) * 100}%`;
  coach.hidden = false;
}

/** A scene other than the current one, so the same scene never comes up twice in a row. */
function nextSceneIndex(): number {
  const n = SCENES.length;
  return (state.sceneIndex + 1 + Math.floor(Math.random() * (n - 1))) % n;
}

/** Generates a scene without an undo snapshot (used at startup). Ignored while a scene is still building. */
function startScene(index: number): void {
  if (state.sceneBusy) return;
  state.sceneIndex = index;
  state.genToken++;
  state.sceneBusy = true;
  syncScenes();
  guide(index);
  view.reset();
  keepScene();
  send({ type: 'generateScene', sceneIndex: index, seed: Math.floor(Math.random() * 2 ** 32), genToken: state.genToken });
  saveSoon();
}

function keepScene(): void {
  try { localStorage.setItem(SCENE_KEY, SCENES[state.sceneIndex]?.name ?? ''); } catch { /* best effort */ }
}

function newScene(index: number): void {
  if (state.sceneBusy || play.level) return;
  pushUndo();
  startScene(index);
}

function cycleScene(delta: number): void {
  const n = SCENES.length;
  newScene((Math.max(state.sceneIndex, 0) + delta + n) % n);
}

// ─── Save, load, autosave ───────────────────────────────────────
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = (): string => new Date().toISOString().replace(/[:.]/g, '-');

async function saveFile(): Promise<void> {
  if (play.level) return;
  const buf = await requestState();
  download(new Blob([buf]), `powderbox-${stamp()}.pbox`);
}

/** True when the buffer carries the save magic and exactly the grid bytes its header declares. */
function isSave(buf: ArrayBuffer): boolean {
  if (buf.byteLength < SAVE_HEADER_BYTES) return false;
  const dv = new DataView(buf);
  const cells = dv.getUint16(4, true) * dv.getUint16(6, true);
  return dv.getUint32(0, true) === SAVE_MAGIC && buf.byteLength === SAVE_HEADER_BYTES + 2 * cells;
}

async function loadFile(file: File): Promise<void> {
  if (play.level) { toast('Go back to the sandbox to load a file.'); return; }
  const buf = await file.arrayBuffer();
  if (!isSave(buf)) {
    toast('That file is not a PowderBox save.');
    return;
  }
  pushUndo();
  send({ type: 'loadState', data: buf });
  adopt(-1);
  setHint('Loaded', file.name.replace(/\.pbox$/, ''));
  saveSoon();
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

function fromBase64(text: string): ArrayBuffer {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Saves a moment after a change, so that a reload finds the latest world. */
let saveTimer = 0;
function saveSoon(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(autosave, 200);
}

function autosave(): void {
  if (!play.level) autosaveNow(); // the sandbox was saved on the way in
}
function autosaveNow(): void {
  void requestState().then((buf) => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, toBase64(buf));
    } catch {
      // Storage blocked or full: autosave is best effort.
    }
  });
}

/** Loads the stored autosave if it is a valid save; returns false otherwise. */
function restoreAutosave(): boolean {
  try {
    const text = localStorage.getItem(AUTOSAVE_KEY);
    if (!text) return false;
    const buf = fromBase64(text);
    if (!isSave(buf)) return false;
    send({ type: 'loadState', data: buf });
    state.sceneIndex = SCENES.findIndex((s) => s.name === localStorage.getItem(SCENE_KEY));
    return true;
  } catch {
    return false;
  }
}

// ─── Recording ──────────────────────────────────────────────────
let recorder: MediaRecorder | null = null;
let recordStart = 0;
let recordStopTimer = 0;
let recordTicker = 0;
// Videos are recorded from a 3x nearest-neighbour copy so players do not blur the 320x200 grid.
const RECORD_SCALE = 3;
const recCanvas = document.createElement('canvas');
recCanvas.width = GRID_W * RECORD_SCALE;
recCanvas.height = GRID_H * RECORD_SCALE;
const recCtx = recCanvas.getContext('2d') as CanvasRenderingContext2D;
recCtx.imageSmoothingEnabled = false;
const drawRecordFrame = (): void => recCtx.drawImage(canvas, 0, 0, recCanvas.width, recCanvas.height);

function updateRecordButton(): void {
  const secs = Math.floor((performance.now() - recordStart) / 1000);
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  recordBtn.textContent = recorder ? `Stop ${clock}` : 'Record a video';
  recordBtn.setAttribute('aria-pressed', String(recorder !== null));
}

function startRecording(): void {
  const mime = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) {
    toast('This browser cannot record the simulation.');
    return;
  }
  drawRecordFrame();
  const rec = new MediaRecorder(recCanvas.captureStream(60), { mimeType: mime });
  const chunks: Blob[] = [];
  rec.addEventListener('dataavailable', (e) => { if (e.data.size) chunks.push(e.data); });
  rec.addEventListener('stop', () => {
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    download(new Blob(chunks, { type: mime }), `powderbox-${stamp()}.${ext}`);
  });
  rec.start();
  recorder = rec;
  recordStart = performance.now();
  recordStopTimer = window.setTimeout(stopRecording, RECORD_MS);
  recordTicker = window.setInterval(updateRecordButton, 250);
  updateRecordButton();
}

function stopRecording(): void {
  if (!recorder) return;
  recorder.stop();
  recorder = null;
  clearTimeout(recordStopTimer);
  clearInterval(recordTicker);
  updateRecordButton();
}

function toggleRecording(): void {
  if (recorder) stopRecording();
  else startRecording();
}

// ─── Toast ──────────────────────────────────────────────────────
let toastTimer = 0;

function toast(text: string): void {
  const node = $('toast');
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { node.hidden = true; }, 3200);
}

// ─── Discoveries ────────────────────────────────────────────────
const book = new Book();
let lastPress = -1e9;
const news: number[] = [];
let newsTimer = 0;

/** One discovery at a time, each long enough to read. */
function announce(n: number): void {
  news.push(n);
  if (!newsTimer) nextNews();
}
function nextNews(): void {
  const n = news.shift();
  const node = $('found');
  node.hidden = n === undefined;
  newsTimer = n === undefined ? 0 : window.setTimeout(nextNews, news.length ? 1600 : 3000);
  if (n === undefined) return;
  node.replaceChildren(el('strong', ENTRIES[n][0]), el('span', ENTRIES[n][2]), el('small', `${book.found.size} of ${ENTRIES.length}`));
  sound.tick();
}

const bookDialog = $<HTMLDialogElement>('book');
function openBook(): void {
  $('book-note').textContent = `${book.found.size} of ${ENTRIES.length} found. The rest come with a hint.`;
  $('entries').replaceChildren(...ENTRIES.map(([name, hint, story], n) => {
    const li = document.createElement('li'), got = book.found.has(n);
    li.className = got ? 'entry is-found' : 'entry';
    li.append(el('strong', got ? name : '?'), el('span', got ? story : hint));
    return li;
  }));
  bookDialog.showModal();
}

// ─── Palette and help, generated from TOOLS ─────────────────────
/** A few pixels of the real material, drawn from its colours, so a tile looks like what it pours. */
function sample(tool: ToolDef): string {
  const c = document.createElement('canvas'), px = 6;
  c.width = 14 * px;
  c.height = 6 * px;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const colors = MATERIALS[tool.emit ?? tool.element].colors;
  for (let y = 0; y < 6; y++) for (let x = 0; x < 14; x++) {
    const h = Math.imul(x + 3, 73856093) ^ Math.imul(y + 5, 19349663) ^ (x * y);
    g.fillStyle = `rgb(${colors[Math.abs(h >> 3) % colors.length]})`;
    g.fillRect(x * px, y * px, px, px);
  }
  return c.toDataURL();
}

function swatch(tool: ToolDef): string {
  if (GLYPHS[tool.id]) {
    return `<span class="swatch glyph"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[tool.id]}</svg></span>`;
  }
  return `<span class="swatch${tool.emit ? ' swatch--source' : ''}" style="background-image:url(${sample(tool)})" aria-hidden="true"></span>`;
}

function toolButton(tool: ToolDef): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tool';
  b.dataset.tool = tool.id;
  b.setAttribute('aria-pressed', 'false');
  if (tool.key) b.setAttribute('aria-keyshortcuts', tool.key);
  b.innerHTML = `${swatch(tool)}<span class="tool-name">${tool.name}</span>`;
  b.addEventListener('click', () => selectTool(tool));
  b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hintTool(tool); });
  b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') restHint(); });
  return b;
}

/** The short bar: what suits this scene, then what you used lately, then the eraser. Tiles keep their places. */
function syncQuick(): void {
  const scene = SCENES[state.sceneIndex]?.tools ?? ['sand', 'water', 'fire', 'seed', 'explode'];
  if (play.level) return fillQuick(play.level.tools);
  const ids = [...new Set([...scene, ...state.recent.slice().reverse()])].filter((id) => id !== 'eraser');
  const keep = [...scene, ...ids.slice(scene.length).slice(scene.length - QUICK_SLOTS)].concat('eraser');
  fillQuick(keep);
}

function fillQuick(keep: string[]): void {
  const quick = $('quick');
  if (keep.join() === quick.dataset.tools) return;
  quick.dataset.tools = keep.join();
  quick.replaceChildren(...keep.map((id) => toolButton(TOOLS.find((t) => t.id === id) as ToolDef)));
}

/** On a phone one group shows at a time; a wide screen has room for all of them. */
function showTab(name: string): void {
  state.tab = name;
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.textContent === name));
  for (const s of document.querySelectorAll<HTMLElement>('.group[data-group]')) s.classList.toggle('is-open', s.dataset.group === name);
}

function buildPalette(): void {
  const rail = $('palette');
  for (const group of new Set(TOOLS.map((t) => t.group))) {
    const section = document.createElement('section');
    section.className = 'group';
    section.dataset.group = group;
    const wrap = document.createElement('div');
    wrap.className = 'tools';
    for (const tool of TOOLS) if (tool.group === group) wrap.append(toolButton(tool));
    section.append(el('h2', group, 'group-name'), wrap);
    rail.append(section);
    const tab = el('button', group, 'tab');
    tab.type = 'button';
    tab.addEventListener('click', () => showTab(group));
    $('tabs').append(tab);
  }
  showTab(state.tab);
}

function buildBrushes(): void {
  BRUSH_SIZES.forEach((size, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'dot';
    b.setAttribute('aria-label', `Brush ${size}`);
    b.style.setProperty('--dot', `${4 + i * 4}px`);
    b.addEventListener('click', () => setBrush(i));
    $('brush').append(b);
  });
  setBrush(state.sizeIndex);
}

function buildShortcuts(): void {
  const list = $('tool-shortcuts');
  for (const tool of TOOLS) {
    const dt = document.createElement('dt');
    if (tool.key) dt.append(el('kbd', tool.key));
    list.append(dt, el('dd', `${tool.name}: ${tool.hint}`));
  }
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Shows the current scene name on the picker button and marks its tile. */
function syncScenes(): void {
  $('scene-name').textContent = SCENES[state.sceneIndex]?.name ?? 'Choose a scene';
  for (const b of sceneGrid.querySelectorAll<HTMLButtonElement>('.scene-opt')) {
    if (Number(b.dataset.scene) === state.sceneIndex) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
}

/** Places an open popover under its button, kept inside the viewport. */
function placeMenus(): void {
  if (menu.matches(':popover-open')) {
    const m = $('menu-open').getBoundingClientRect();
    menu.style.left = `${clamp(m.right - menu.offsetWidth, 8, window.innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${m.bottom + 8}px`;
  }
  if (!sceneMenu.matches(':popover-open')) return;
  const r = picker.getBoundingClientRect();
  sceneMenu.style.left = `${clamp(r.left, 8, window.innerWidth - sceneMenu.offsetWidth - 8)}px`;
  sceneMenu.style.top = `${r.bottom + 8}px`;
}

function buildSceneOptions(): void {
  SCENES.forEach((scene, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'scene-opt';
    b.dataset.scene = String(i);
    const img = document.createElement('img');
    img.src = `${import.meta.env.BASE_URL}scenes/${slug(scene.name)}.png`;
    img.width = 320;
    img.height = 200;
    img.loading = 'lazy';
    img.alt = '';
    b.append(img, el('strong', scene.name, 'scene-opt-name'), el('span', scene.description, 'scene-opt-desc'));
    b.addEventListener('click', () => {
      newScene(i); // the same one again is a fresh start
      sceneMenu.hidePopover();
    });
    sceneGrid.append(b);
  });
  sceneMenu.addEventListener('toggle', placeMenus);
  menu.addEventListener('toggle', placeMenus);
  syncScenes();
}

// ─── Keyboard ───────────────────────────────────────────────────
/** True while the user is typing or a dialog owns the keyboard, so shortcuts must stay quiet. */
function isTyping(target: EventTarget | null): boolean {
  if (help.open || play.choosing || bookDialog.open) return true;
  return target instanceof HTMLElement && target.closest('input, select, textarea, [contenteditable="true"]') !== null;
}

const COMMANDS: Record<string, () => void> = {
  ' ': togglePause,
  '.': step,
  w: cycleWind,
  g: flipGravity,
  c: clearCanvas,
  n: () => newScene(nextSceneIndex()),
  r: () => (play.level ? play.retry() : toggleRecording()),
  '?': () => help.showModal(),
  '[': () => resizeBrush(-1),
  '-': () => resizeBrush(-1),
  ']': () => resizeBrush(1),
  '=': () => resizeBrush(1),
  '+': () => resizeBrush(1),
  ArrowLeft: () => cycleScene(-1),
  ArrowRight: () => cycleScene(1),
};

const CTRL_COMMANDS: Record<string, () => void> = {
  z: undo,
  s: () => void saveFile(),
  o: () => fileInput.click(),
};

/** Space presses a button reached with the keyboard, or one on a game's card; otherwise it pauses. */
const pressable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && t.closest('button') !== null && (t.closest('#card') !== null || t.matches(':focus-visible'));

window.addEventListener('keydown', (e) => {
  if (isTyping(e.target) || (e.key === ' ' && pressable(e.target))) return;
  if (e.ctrlKey || e.metaKey) {
    const run = CTRL_COMMANDS[e.key.toLowerCase()];
    if (run) {
      e.preventDefault();
      run();
    }
    return;
  }
  if (e.altKey) return;
  const run = COMMANDS[e.key] ?? COMMANDS[e.key.toLowerCase()];
  if (run) {
    e.preventDefault();
    run();
    return;
  }
  const tool = TOOLS.find((t) => t.key === e.key.toLowerCase());
  if (tool) {
    e.preventDefault();
    selectTool(tool);
  }
});

// Space is handled above; stop a focused button from also activating on release.
window.addEventListener('keyup', (e) => {
  if (e.key === ' ' && !isTyping(e.target) && !pressable(e.target)) e.preventDefault();
});

// ─── Wiring ─────────────────────────────────────────────────────
const on = (id: string, fn: () => void): void => $(id).addEventListener('click', fn);

on('play', togglePause);
on('step', step);
on('speed', cycleSpeed);
on('wind', cycleWind);
on('gravity', flipGravity);
on('clear', clearCanvas);
on('undo', undo);
on('retry', () => play.retry());
on('sound', () => { sound.toggle(); syncControls(); });
on('zoom-reset', () => view.reset());
const onMenu = (id: string, fn: () => void): void => on(id, () => { menu.hidePopover(); fn(); });
onMenu('new-scene', () => newScene(nextSceneIndex()));
onMenu('save', () => void saveFile());
onMenu('load', () => fileInput.click());
onMenu('record', toggleRecording);
onMenu('help-open', () => help.showModal());
onMenu('book-open', openBook);
on('book-close', () => bookDialog.close());
on('help-close', () => help.close());

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadFile(file);
  fileInput.value = '';
});

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  if (!file) return;
  if (file.name.endsWith('.pbox')) void loadFile(file);
  else toast('Drop a .pbox save file to load it.');
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { autosave(); sound.suspend(); } else sound.resume();
});
window.setInterval(autosave, AUTOSAVE_MS);

if (!('MediaRecorder' in window)) recordBtn.hidden = true;

// ─── Games ──────────────────────────────────────────────────────
/** The sandbox as it was when the player went off to play. */
let home: { world: Promise<ArrayBuffer>; gravity: Gravity; tool: ToolDef; size: number; paused: boolean; speed: number } | null = null;

const play: Play = new Play({
  send, sound, toast,
  enter(level, fresh) {
    if (!home) {
      autosaveNow();
      home = { world: requestState(), gravity: state.gravity, tool: state.tool, size: state.sizeIndex, paused: state.paused, speed: state.speed };
    }
    state.hold = null;
    state.gravity = 1;
    state.paused = false;
    brief = [level.name, level.brief];
    coach.hidden = true;
    view.reset();
    $('quick-title').textContent = 'Your tools';
    $('gravity').hidden = !level.gravity;
    if (fresh) setBrush(level.brush);
    selectTool(TOOLS.find((t) => t.id === level.tools[0]) as ToolDef);
    restHint();
    syncControls();
  },
  retool(tools) {
    fillQuick(tools);
    syncControls();
  },
  found: () => book.found.size,
  openBook,
  hint(title, text) { brief = [title, text]; restHint(); },
  leave() {
    const h = home;
    home = null;
    if (!h) return;
    state.gravity = h.gravity;
    state.paused = h.paused;
    state.speed = h.speed;
    brief = null;
    $('quick-title').textContent = 'Good here';
    $('gravity').hidden = false;
    setBrush(h.size);
    selectTool(h.tool);
    syncControls();
    send({ type: 'endGame' });
    void h.world.then((data) => {
      send({ type: 'loadState', data });
      send({ type: 'sky', name: SCENES[state.sceneIndex]?.sky ?? 'night' });
      send({ type: 'gravity', direction: state.gravity });
      send({ type: 'wind', direction: WIND[state.windIndex][0] });
    });
  },
});

// ─── Render loop ────────────────────────────────────────────────
const clock = new Clock();

function nextSteps(now: number): number {
  const due = clock.ticks(now, state.speed);
  const steps = play.waiting || play.planning ? 0 : state.paused ? (state.stepOnce ? 1 : 0) : due;
  state.stepOnce = false;
  return steps;
}

/** Draws the latest frame and keeps exactly one tick in flight (backpressure). */
function frameLoop(now: number): void {
  requestAnimationFrame(frameLoop);
  shake.frame();
  const frame = state.frame;
  if (frame) {
    // The frame's buffer is transferred from the worker, so it is a plain ArrayBuffer.
    ctx.putImageData(new ImageData(frame.pixels as Uint8ClampedArray<ArrayBuffer>, GRID_W, GRID_H), 0, 0);
    if (recorder) drawRecordFrame();
    state.frame = null;
  }
  if (!state.awaiting) {
    send({ type: 'tick', steps: nextSteps(now) });
    state.awaiting = true;
  }
  pour(now);
}

// ─── Boot ───────────────────────────────────────────────────────
buildPalette();
buildBrushes();
buildShortcuts();
buildSceneOptions();
view.fit();
send({ type: 'init', width: GRID_W, height: GRID_H });
if (restoreAutosave()) {
  const scene = SCENES[state.sceneIndex];
  if (scene) send({ type: 'sky', name: scene.sky });
  selectTool(TOOLS.find((t) => t.id === scene?.tools[0]) ?? state.tool);
  syncScenes();
  restoreForces();
} else startScene(SCENES.findIndex((s) => s.name === FIRST_SCENE));
requestAnimationFrame(frameLoop);
