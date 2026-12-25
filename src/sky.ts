// The backdrop behind empty cells: a gradient, stars and distant hills, painted once per scene. Kept dark so matter reads.
export type SkyName = 'night' | 'dusk' | 'dawn' | 'frost' | 'desert' | 'forest' | 'cave' | 'room' | 'sea' | 'storm';
type RGB = [number, number, number];

interface Look { top: RGB; low: RGB; stars?: number; hills?: RGB[]; base?: number; glow?: [number, number, number, RGB]; dim?: number }

const LOOKS: Record<SkyName, Look> = {
  night: { top: [10, 11, 24], low: [30, 24, 48], stars: 120, hills: [[20, 19, 38]], base: 160 },
  dusk: { top: [22, 16, 44], low: [92, 42, 46], stars: 50, hills: [[50, 28, 48], [34, 20, 38]], base: 150, glow: [0.75, 0.86, 90, [70, 30, 6]] },
  dawn: { top: [24, 34, 62], low: [92, 66, 70], stars: 18, hills: [[52, 48, 70], [38, 36, 56]], base: 146, glow: [0.2, 0.8, 90, [50, 32, 14]] },
  frost: { top: [14, 24, 46], low: [48, 74, 98], stars: 70, hills: [[42, 62, 86], [30, 48, 70]], base: 116 },
  desert: { top: [34, 28, 60], low: [120, 70, 48], stars: 26, hills: [[84, 50, 48]], base: 122, glow: [0.25, 0.12, 110, [40, 22, 6]] },
  forest: { top: [12, 28, 40], low: [34, 66, 62], stars: 30, hills: [[24, 50, 50], [18, 38, 40]], base: 140 },
  cave: { top: [16, 14, 22], low: [24, 20, 32], dim: 0.8 },
  room: { top: [30, 26, 38], low: [44, 34, 42], dim: 0.92 },
  sea: { top: [18, 26, 48], low: [58, 74, 92], stars: 24, hills: [[44, 58, 78]], base: 100, glow: [0.12, 0.45, 80, [44, 28, 12]] },
  storm: { top: [18, 20, 30], low: [48, 50, 64], hills: [[36, 38, 52], [28, 30, 42]], base: 140 },
};

export interface Sky { rgb: Uint8Array; /** Ambient light on matter, 1 = full. */ ambient: number }

export function paintSky(name: SkyName, w: number, h: number): Sky {
  const look = LOOKS[name] ?? LOOKS.night;
  const rgb = new Uint8Array(w * h * 3);
  const rand = (n: number): number => { const s = Math.sin(n * 127.1 + name.length * 311.7) * 43758.5453; return s - Math.floor(s); };
  const put = (x: number, y: number, c: RGB): void => { if (x >= 0 && y >= 0 && x < w && y < h) rgb.set(c, (y * w + x) * 3); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Ordered dither: a dark gradient bands badly in 8 bits.
    const f = Math.min(1, Math.max(0, y / (h * 0.9) + (((x & 1) * 2 + ((x ^ y) & 1)) / 4 - 0.375) * 0.05));
    let g = 0;
    if (look.glow) {
      const [gx, gy, r] = look.glow, d = Math.hypot(x - gx * w, y - gy * h) / r;
      g = Math.max(0, 1 - d) ** 2;
    }
    put(x, y, look.top.map((t, c) => t + (look.low[c] - t) * f + g * (look.glow?.[3][c] ?? 0)) as RGB);
  }
  for (let n = 0; n < (look.stars ?? 0); n++) {
    const x = Math.floor(rand(n) * w), y = Math.floor(rand(n + 500) ** 1.6 * h * 0.7), b = 40 + rand(n + 900) * 90;
    const i = (y * w + x) * 3;
    put(x, y, [rgb[i] + b, rgb[i + 1] + b, rgb[i + 2] + b].map((v) => Math.min(190, v)) as RGB);
  }
  (look.hills ?? []).forEach((c, k) => {
    for (let x = 0; x < w; x++) {
      const y0 = (look.base ?? 150) + k * 12 - 16 * Math.sin(x / 38 + k * 2 + name.length) - 7 * Math.sin(x / 13 + k * 5) - 3 * Math.sin(x / 5 + k);
      for (let y = Math.max(0, Math.round(y0)); y < h; y++) put(x, y, c);
    }
  });
  return { rgb, ambient: look.dim ?? 1 };
}
