import type { Move } from './play';

/** One way through each puzzle. Not always the cheapest, but it has to work whatever the dice say. */
export const SOLUTIONS: Record<string, Move[]> = {
  'first-pour': [{ at: 0.5, tool: 'water', path: [160, 110], hold: 2.2 }],
  downhill: [{ at: 0.5, tool: 'wall', path: [15, 62, 253, 122] }],
  fuse: [
    { at: 0.5, tool: 'gunpowder', path: [81, 147, 93, 147] }, { at: 1, tool: 'gunpowder', path: [131, 147, 145, 147] },
    { at: 1.5, tool: 'gunpowder', path: [177, 147, 191, 147] },
    { at: 4, tool: 'fire', path: [44, 148] },
  ],
  gap: [{ at: 0.5, tool: 'wood', path: [126, 131, 194, 131] }],
  pegs: [{ at: 0.5, tool: 'sand', path: [172, 12], hold: 4 }],
  'house-fire': [0.4, 1.4, 2.4, 3.4, 5].map((at): Move => ({ at, tool: 'water', path: [40, 145, 50, 145, 60, 145, 72, 145, 84, 145, 96, 145, 108, 145], hold: 0.1 })),
  'blast-door': [{ at: 1, tool: 'explode', path: [179, 98] }, { at: 3, tool: 'explode', path: [179, 111] }],
  'high-tide': [{ at: 14, tool: 'water', path: [155, 100], hold: 3.6 }],
  'cold-feet': [{ at: 0.5, tool: 'cryo', path: [122, 126, 198, 126] }, { at: 1.5, tool: 'cryo', path: [198, 126, 122, 126] }],
  'green-fingers': [{ at: 0.5, tool: 'ash', path: [140, 148, 180, 148] }, { at: 2.5, tool: 'seed', path: [140, 140, 180, 140], brush: 0 }],
  circuit: [{ at: 0.5, tool: 'metal', path: [34, 149, 90, 72, 101, 72, 168, 117, 177, 117, 235, 94, 245, 94, 280, 159] }],
  timber: [{ at: 0.5, tool: 'explode', path: [146, 152] }, { at: 0.8, tool: 'explode', path: [174, 152] }],
  umbrella: [{ at: 0.3, tool: 'wall', path: [112, 124, 160, 92, 208, 124] }],
  'upside-down': [{ at: 0.5, tool: 'water', path: [160, 160], hold: 2 }, { at: 4, gravity: -1 }],
  stairs: [{ at: 0.5, tool: 'sand', path: [192, 100], hold: 1.6 }],
  chain: [
    ...[[64, 98, 95, 86], [100, 86, 131, 100], [136, 102, 167, 116], [172, 116, 203, 102], [208, 100, 239, 86]].flatMap(([x0, y0, x1, y1], k): Move[] =>
      [0.2, 0.4, 0.6, 0.8].map((f) => ({ at: 0.2 + k * 0.1, tool: 'tnt', path: [Math.round(x0 + (x1 - x0) * f), Math.round(y0 + (y1 - y0) * f)] }))),
    { at: 1, tool: 'fire', path: [61, 100] },
  ],
  termites: [150, 152, 154, 164, 166, 168].map((x, k): Move => ({ at: 0.2 + k * 0.05, tool: 'termite', path: [x, 168] })),
  'lava-fall': [{ at: 0.1, tool: 'wall', path: [149, 48, 171, 48] }, { at: 0.3, tool: 'wall', path: [142, 141, 178, 141] }],
};
/** Seconds a solution may take, where 45 is not enough. */
export const LIMIT: Record<string, number> = { termites: 120, stairs: 60, 'high-tide': 60 };
