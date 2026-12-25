// Thin adapter: maps WorkerInput messages onto the Sim engine and posts frames back.
import { Sim } from '../sim';
import { GRID_W, GRID_H, type WorkerInput, type FrameMessage, type PickedMessage, type StateMessage } from '../types';
import { Game } from '../game';
import { Village } from '../survival';
import { LEVELS } from '../levels';
import { mirrored } from '../progress';
import { SCENES, buildScenePlacement } from '../scenes';

const ctx = self as unknown as {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<WorkerInput>) => void) | null;
};

let sim = new Sim(GRID_W, GRID_H);
let game: Game | Village | null = null;
let run = 0;

function endGame(): void {
  game?.end();
  game = null;
}

function frame(extra: Partial<FrameMessage> = {}): void {
  const pixels = new Uint8ClampedArray(sim.w * sim.h * 4);
  const particles = sim.render(pixels);
  if (game) {
    game.draw(new Uint32Array(pixels.buffer));
    if (game instanceof Game) extra.game = game.status();
    else extra.village = game.status();
    extra.run = run;
  }
  const msg: FrameMessage = { type: 'frame', pixels, particles, effects: sim.takeEffects(), seen: sim.takeSeen(), ...extra };
  ctx.postMessage(msg, [pixels.buffer as ArrayBuffer]);
}

ctx.onmessage = (e: MessageEvent<WorkerInput>) => {
  const m = e.data;
  switch (m.type) {
    case 'init':
      sim = new Sim(m.width, m.height);
      break;
    case 'tick': {
      const steps = Math.min(8, Math.max(0, m.steps | 0));
      for (let k = 0; k < steps; k++) { sim.step(); game?.tick(); }
      frame();
      break;
    }
    case 'level': {
      endGame();
      const level = LEVELS.find((l) => l.id === m.id);
      run = m.run;
      if (level) game = new Game(sim, m.mirror ? mirrored(level, sim.w) : level, m.seed);
      break;
    }
    case 'survive':
      endGame();
      run = m.run;
      game = new Village(sim, m.seed);
      break;
    case 'choose':
      if (game instanceof Village) game.choose(m.id);
      break;
    case 'endGame':
      endGame();
      break;
    case 'paint':
      if (game && !game.allows(m.tool)) break;
      sim.paint(m.x0, m.y0, m.x1, m.y1, m.element, m.radius, m.emit);
      break;
    case 'explode':
      if (game && !game.spend('explode', m.x, m.y, m.radius)) break;
      sim.explode(m.x, m.y, m.radius);
      break;
    case 'lightning':
      if (game && !game.spend('lightning', m.x, m.y)) break;
      sim.lightning(m.x, m.y);
      break;
    case 'clear':
      if (game) break;
      sim.clear();
      break;
    case 'wind':
      if (game) break;
      sim.wind = m.direction;
      break;
    case 'gravity':
      if (game && !(game instanceof Game && game.level.gravity)) break;
      sim.gravity = m.direction;
      break;
    case 'generateScene':
      endGame();
      sim.clear();
      try {
        sim.setSky(SCENES[m.sceneIndex].sky);
        sim.loadCells(buildScenePlacement(m.sceneIndex, m.seed));
        if (SCENES[m.sceneIndex].sky !== 'room') sim.bury();
      } catch {
        // Bad scene index or generator failure: leave the grid empty and still reply.
      }
      frame({ sceneGenToken: m.genToken });
      break;
    case 'saveState': {
      const data = sim.serialize();
      const msg: StateMessage = { type: 'state', data };
      ctx.postMessage(msg, [data]);
      break;
    }
    case 'sky':
      sim.setSky(m.name);
      if (m.name !== 'room') sim.bury();
      break;
    case 'pick': {
      const i = m.y * sim.w + m.x;
      ctx.postMessage({ type: 'picked', element: sim.grid[i], life: sim.life[i] } satisfies PickedMessage);
      break;
    }
    case 'loadState':
      endGame();
      sim.deserialize(m.data); // invalid buffers are ignored by design
      break;
  }
};
