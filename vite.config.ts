import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/powder-box/',
  // Generous limits: the engine tests run on shared machines.
  test: { testTimeout: 60_000 },
  worker: {
    format: 'es',
  },
});
