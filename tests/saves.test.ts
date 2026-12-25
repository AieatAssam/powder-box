// Saves made by the first release must keep loading, cell for cell, whatever the engine learns later.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim';
import { GRID_H, GRID_W, SAVE_HEADER_BYTES } from '../src/types';

describe('saves from the first release', () => {
  for (const name of ['v1-volcano', 'v1-lab']) {
    it(`${name} loads exactly and runs`, () => {
      const raw = inflateSync(readFileSync(`tests/fixtures/${name}.pbox.z`));
      const buf = new Uint8Array(raw).buffer;
      const sim = new Sim();
      expect(sim.deserialize(buf)).toBe(true);
      const n = GRID_W * GRID_H, bytes = new Uint8Array(buf);
      expect(Buffer.compare(sim.grid, bytes.subarray(SAVE_HEADER_BYTES, SAVE_HEADER_BYTES + n))).toBe(0);
      expect(Buffer.compare(sim.life, bytes.subarray(SAVE_HEADER_BYTES + n, SAVE_HEADER_BYTES + 2 * n))).toBe(0);
      for (let t = 0; t < 30; t++) sim.step();
    });
  }
});
