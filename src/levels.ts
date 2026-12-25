// The puzzles, in playing order. Each is a small stage built by hand; tests/levels.test.ts plays every one of them.
import type { Level } from './game';
import { hut, jar, tree, type Canvas } from './scenes';
import { Element as E, GRID_H as H, GRID_W as W } from './types';

/** Rock from row y down to the bottom of the picture, between two columns. */
const rock = (c: Canvas, x0: number, x1: number, y: number): void => c.rect(x0, y, x1 - x0 + 1, H - y, E.STONE);
/** An open glass standing on `base`, and the zone inside it. */
const glass = (c: Canvas, x: number, base: number, w: number, h: number): void => jar(c, x, base, w, h, E.EMPTY, 0);
const inGlass = (x: number, base: number, w: number, h: number) => ({ x: x + 2, y: base - h + 1, w: w - 4, h: h - 2 });

export const LEVELS: Level[] = [
  {
    id: 'first-pour', name: 'First Pour', sky: 'dawn', tools: ['water'], ink: 1200, par: [800, 1000], brush: 2,
    brief: 'Fill the glass. Press above it and hold to pour, and stop before you spill.',
    goals: [{ kind: 'fill', element: E.WATER, zone: inGlass(138, 169, 44, 40), n: 600, text: 'Water in the glass' }],
    build: (c) => { rock(c, 0, W - 1, 170); glass(c, 138, 169, 44, 40); tree(c, 40, 170, 30); tree(c, 268, 170, 24); },
  },
  {
    id: 'downhill', name: 'Downhill', sky: 'forest', tools: ['wall'], ink: 1100, par: [760, 900], brush: 1,
    brief: 'The spring never stops. Draw a slope that carries the water across to the glass.',
    goals: [{ kind: 'fill', element: E.WATER, zone: inGlass(250, 169, 40, 44), n: 450, text: 'Water in the glass' }],
    shut: [{ x: 258, y: 0, w: 62, h: 170 }],
    build: (c) => {
      rock(c, 0, 14, 60); rock(c, 15, W - 1, 170);
      c.rect(0, 24, 30, 6, E.STONE); c.rect(18, 30, 8, 1, E.CLONE, E.WATER);
      c.rect(60, 169, 150, 1, E.VOID); c.rect(56, 166, 4, 4, E.WALL); c.rect(210, 166, 4, 4, E.WALL);
      glass(c, 250, 169, 40, 44);
    },
  },
  {
    id: 'fuse', name: 'Mend the Fuse', sky: 'dusk', tools: ['gunpowder'], ink: 320, par: [130, 210], brush: 1, plan: true,
    brief: 'The fuse to the vault is broken in three places. Patch the gaps with gunpowder before the torch at the far end lights it.',
    goals: [{ kind: 'clear', element: E.TNT, n: 0, text: 'TNT left' }],
    shut: [{ x: 206, y: 0, w: 114, h: 200 }],
    build: (c) => {
      rock(c, 0, W - 1, 150);
      for (const [a, b] of [[40, 80], [94, 130], [146, 176], [192, 262]]) c.rect(a, 148, b - a + 1, 2, E.GUNPOWDER);
      c.rect(38, 148, 2, 2, E.CLONE, E.FIRE);
      c.rect(252, 116, 44, 4, E.WALL); c.rect(292, 116, 4, 34, E.WALL); c.rect(252, 116, 4, 28, E.WALL);
      c.rect(262, 132, 24, 18, E.TNT);
    },
  },
  {
    id: 'gap', name: 'Mind the Gap', sky: 'dusk', tools: ['wood'], ink: 420, par: [235, 310], brush: 1,
    brief: 'They walk until something stops them. Bridge the lava before the first one gets there.',
    goals: [{ kind: 'rescue', n: 5, text: 'Safely home' }],
    hatch: { x: 24, y: 129, dir: 1, n: 6 }, door: { x: 296, y: 129 },
    build: (c) => {
      rock(c, 0, 128, 130); rock(c, 192, W - 1, 130); c.rect(129, 186, 63, 14, E.STONE); c.rect(129, 170, 63, 16, E.LAVA);
         },
  },
  {
    id: 'pegs', name: 'Peg Board', sky: 'desert', tools: ['sand'], ink: 1500, par: [600, 900], brush: 1,
    brief: 'Sand may only be poured at the top. Find the spot from which it finds its way into the glass.',
    goals: [{ kind: 'fill', element: E.SAND, zone: inGlass(196, 179, 34, 30), n: 250, text: 'Sand in the glass' }],
    shut: [{ x: 0, y: 26, w: W, h: 174 }],
    build: (c) => {
      rock(c, 0, W - 1, 180);
      c.rect(20, 179, 172, 1, E.VOID); c.rect(236, 179, 72, 1, E.VOID); c.rect(16, 176, 4, 4, E.WALL); c.rect(192, 176, 4, 4, E.WALL); c.rect(232, 176, 4, 4, E.WALL); c.rect(308, 176, 4, 4, E.WALL);
      for (let r = 0; r < 4; r++) for (let x = 24 + (r % 2) * 14; x < 300; x += 28) c.disc(x, 44 + r * 16, 2, E.WALL);
      // A roof over the glass, and one chute under its eaves that leads in.
      c.line(213, 104, 184, 133, E.WALL, 3); c.line(213, 104, 244, 135, E.WALL, 3); c.line(156, 112, 194, 150, E.WALL, 3);
      glass(c, 196, 179, 34, 30);
    },
  },
  {
    id: 'house-fire', name: 'House Fire', sky: 'night', tools: ['water'], ink: 1000, par: [300, 600], brush: 2,
    brief: 'The boardwalk is burning, and it leads to the house. Put it out before the flames arrive.',
    goals: [{ kind: 'guard', element: E.WOOD, zone: { x: 224, y: 112, w: 50, h: 38 }, share: 0.85, secs: 40, text: 'House still standing' }],
    build: (c) => {
      rock(c, 0, W - 1, 158);
      c.rect(30, 148, 200, 3, E.WOOD);
      for (let x = 40; x < 225; x += 24) c.rect(x, 151, 3, 7, E.WOOD);
      for (let x = 44; x < 66; x++) for (let y = 148; y < 151; y++) c.set(x, y, E.WOOD, 200);
      hut(c, 226, 150, 44, 34); c.rect(224, 150, 48, 8, E.STONE);
      tree(c, 296, 158, 30);
    },
  },
  {
    id: 'blast-door', name: 'Blast Door', sky: 'cave', tools: ['explode'], ink: 440, par: [220, 330], brush: 2,
    brief: 'Rock blocks the tunnel. Blow it open and clear the rubble, but not while anyone is standing next to it.',
    goals: [{ kind: 'rescue', n: 4, text: 'Safely home' }],
    hatch: { x: 24, y: 119, dir: 1, n: 6, every: 60 }, door: { x: 296, y: 119 },
    build: (c) => {
      c.rect(0, 0, W, H, E.STONE); c.rect(10, 90, 300, 30, E.EMPTY);
      c.rect(0, 120, W, 6, E.WALL); c.rect(0, 84, W, 6, E.WALL);
      c.rect(174, 90, 10, 30, E.STONE);
    },
  },
  {
    id: 'high-tide', name: 'High Tide', sky: 'sea', tools: ['water'], ink: 3000, par: [2150, 2600], brush: 3,
    brief: 'They have walked into a pit, and nobody can climb out. Everybody can swim.',
    goals: [{ kind: 'rescue', n: 5, text: 'Safely home' }],
    hatch: { x: 40, y: 109, dir: 1, n: 6 }, door: { x: 270, y: 109 },
    build: (c) => {
      rock(c, 0, W - 1, 110); c.rect(130, 110, 50, 34, E.EMPTY);
      c.rect(0, 100, 6, 10, E.STONE); c.rect(314, 100, 6, 10, E.STONE);
    },
  },
  {
    id: 'cold-feet', name: 'Cold Feet', sky: 'dusk', tools: ['cryo'], ink: 560, par: [340, 450], brush: 1,
    brief: 'Cryo turns lava to stone. Give them something to walk on, without any gaps.',
    goals: [{ kind: 'rescue', n: 5, text: 'Safely home' }],
    hatch: { x: 24, y: 129, dir: 1, n: 6 }, door: { x: 296, y: 129 },
    build: (c) => { rock(c, 0, W - 1, 130); c.rect(120, 131, 80, 18, E.LAVA); c.rect(120, 130, 80, 1, E.EMPTY); },
  },
  {
    id: 'green-fingers', name: 'Green Fingers', sky: 'dawn', tools: ['ash', 'seed'], ink: 400, par: [170, 280], brush: 1,
    brief: 'Grow something tall enough to reach the box. Seeds need water or a bed of ash, and there is no water.',
    goals: [{ kind: 'fill', element: E.PLANT, zone: { x: 110, y: 108, w: 100, h: 16 }, n: 30, text: 'Leaves in the box' }],
    shut: [{ x: 0, y: 0, w: W, h: 124 }],
    build: (c) => { rock(c, 0, W - 1, 160); c.rect(100, 158, 120, 2, E.STONE); c.rect(100, 154, 3, 6, E.STONE); c.rect(217, 154, 3, 6, E.STONE); hut(c, 30, 160, 20, 14, true); },
  },
  {
    id: 'circuit', name: 'Short Circuit', sky: 'room', tools: ['metal'], ink: 520, par: [305, 380], brush: 0,
    brief: 'The battery pulses once a second. Run a wire from it to the TNT, around the walls.',
    goals: [{ kind: 'clear', element: E.TNT, n: 0, text: 'TNT left' }],
    build: (c) => {
      c.rect(0, 0, W, 4, E.WALL); c.rect(0, 0, 4, H, E.WALL); c.rect(W - 4, 0, 4, H, E.WALL); c.rect(0, 184, W, 16, E.WALL);
      c.rect(26, 158, 14, 26, E.WALL); c.rect(28, 150, 10, 8, E.BATTERY);
      c.rect(92, 74, 8, 110, E.WALL); c.rect(168, 4, 8, 112, E.WALL); c.rect(236, 96, 8, 88, E.WALL);
      c.rect(270, 160, 24, 24, E.TNT);
    },
  },
  {
    id: 'timber', name: 'Timber', sky: 'storm', tools: ['explode'], ink: 330, par: [220, 280], brush: 2,
    brief: 'Bring the tower down until nothing stands above the line. It has two legs, and it only falls if both go.',
    goals: [{ kind: 'clear', zone: { x: 100, y: 20, w: 120, h: 42 }, n: 0, text: 'Blocks above the line' }],
    shut: [{ x: 0, y: 0, w: W, h: 112 }],
    build: (c) => {
      rock(c, 0, W - 1, 172);
      c.rect(138, 58, 44, 72, E.STONE);
      for (let y = 66; y < 124; y += 12) for (let x = 144; x < 176; x += 10) c.rect(x, y, 5, 6, E.GLASS);
      c.rect(136, 54, 48, 4, E.METAL); c.rect(143, 130, 6, 42, E.STONE); c.rect(171, 130, 6, 42, E.STONE);
      hut(c, 40, 172, 24, 16); tree(c, 270, 172, 30);
    },
  },
  {
    id: 'umbrella', name: 'Umbrella', sky: 'storm', tools: ['wall'], ink: 460, par: [250, 340], brush: 1, plan: true,
    brief: 'It is about to rain into the cellar. Put a roof over it. There are drains on both sides for the water it sheds.',
    goals: [{ kind: 'keepout', element: E.WATER, zone: { x: 130, y: 130, w: 60, h: 34 }, n: 160, secs: 20, text: 'Water in the cellar' }],
    shut: [{ x: 0, y: 0, w: W, h: 60 }],
    build: (c) => {
      rock(c, 0, W - 1, 130); c.rect(130, 130, 60, 34, E.EMPTY);
      for (const x of [92, 196]) { c.rect(x, 130, 32, 6, E.EMPTY); c.rect(x, 136, 32, 2, E.VOID); }
      c.rect(112, 20, 96, 5, E.STONE); for (let x = 116; x < 206; x += 11) c.set(x, 25, E.CLONE, E.WATER);
      hut(c, 20, 130, 34, 20, true); tree(c, 270, 130, 34);
    },
  },
  {
    id: 'upside-down', name: 'Upside Down', sky: 'cave', tools: ['water'], ink: 1400, par: [650, 950], brush: 2, gravity: true,
    brief: 'The glass hangs from the ceiling with its mouth down. Pour first, then press Gravity.',
    goals: [{ kind: 'fill', element: E.WATER, zone: { x: 142, y: 14, w: 36, h: 32 }, n: 330, text: 'Water in the glass' }],
    shut: [{ x: 0, y: 0, w: W, h: 128 }],
    build: (c) => {
      c.rect(0, 0, W, 10, E.STONE); c.rect(0, 184, W, 16, E.STONE); c.rect(0, 0, 8, H, E.STONE); c.rect(W - 8, 0, 8, H, E.STONE);
      c.rect(140, 10, 40, 38, E.GLASS); c.rect(142, 14, 36, 34, E.EMPTY);
      // A funnel, so the rising water finds the mouth.
      c.line(60, 110, 138, 52, E.WALL, 3); c.line(260, 110, 182, 52, E.WALL, 3);
      c.rect(60, 110, 3, 74, E.STONE); c.rect(258, 110, 3, 74, E.STONE);
    },
  },
  {
    id: 'stairs', name: 'Sand Stairs', sky: 'desert', tools: ['sand', 'water'], ink: 2600, par: [1150, 1700], brush: 3,
    brief: 'The cliff is too high to climb, but a heap of sand is a staircase.',
    goals: [{ kind: 'rescue', n: 5, text: 'Safely home' }],
    hatch: { x: 24, y: 159, dir: 1, n: 6, every: 80 }, door: { x: 290, y: 119 },
    build: (c) => { rock(c, 0, 199, 160); rock(c, 200, W - 1, 120); c.rect(0, 148, 6, 12, E.STONE); c.rect(314, 110, 6, 10, E.STONE); },
  },
  {
    id: 'chain', name: 'Chain Reaction', sky: 'storm', tools: ['tnt', 'fire'], ink: 60, par: [22, 34], brush: 0,
    brief: 'Every block must go, and a blast reaches nine cells. Bridge the gaps with TNT of your own. Fire starts it.',
    goals: [{ kind: 'clear', element: E.TNT, n: 0, text: 'TNT left' }],
    shut: [60, 96, 132, 168, 204, 240].map((x, k) => ({ x: x - 5, y: [100, 84, 100, 116, 100, 84][k] - 5, w: 14, h: 100 })).slice(1),
    build: (c) => {
      rock(c, 0, W - 1, 170);
      [60, 96, 132, 168, 204, 240].forEach((x, k) => {
        const y = [100, 84, 100, 116, 100, 84][k];
        c.rect(x, y + 4, 4, 170 - y - 4, E.WALL); c.rect(x, y, 4, 4, E.TNT);
      });
    },
  },
  {
    id: 'termites', name: 'Hungry Guests', sky: 'forest', tools: ['termite'], ink: 30, par: [6, 14], brush: 0,
    brief: 'Termites eat wood and multiply. Seat a few where they will bring the whole tree house down. Speed helps here.',
    goals: [{ kind: 'clear', element: E.WOOD, zone: { x: 110, y: 40, w: 100, h: 62 }, n: 0, text: 'Wood above the line' }],
    shut: [{ x: 0, y: 0, w: W, h: 112 }],
    build: (c) => {
      rock(c, 0, W - 1, 170);
      c.rect(156, 104, 6, 66, E.WOOD); c.rect(130, 100, 58, 4, E.WOOD); hut(c, 138, 100, 40, 26);
      tree(c, 50, 170, 34); tree(c, 270, 170, 28);
    },
  },
  {
    id: 'lava-fall', name: 'Lava Fall', sky: 'cave', tools: ['wall', 'cryo'], ink: 420, par: [170, 260], brush: 1, plan: true,
    brief: 'Lava will pour across the way out, into a hole nobody can jump. Two problems, one bottle.',
    goals: [{ kind: 'rescue', n: 5, text: 'Safely home' }],
    hatch: { x: 24, y: 139, dir: 1, n: 6 }, door: { x: 296, y: 139 },
    build: (c) => {
      rock(c, 0, W - 1, 140); c.rect(0, 0, W, 50, E.STONE); c.rect(150, 40, 20, 10, E.EMPTY); c.rect(152, 40, 16, 1, E.CLONE, E.LAVA);
      c.rect(144, 140, 32, 48, E.EMPTY); c.rect(144, 186, 32, 1, E.VOID); c.rect(144, 187, 32, 2, E.WALL);
      c.rect(0, 128, 5, 12, E.STONE); c.rect(315, 128, 5, 12, E.STONE);
    },
  },
];
