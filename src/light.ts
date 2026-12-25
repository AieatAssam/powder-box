// Soft light on a quarter-size grid: glowing cells feed it, it spreads through air and dies quickly inside solid matter.
const SHIFT = 2;

export class Light {
  readonly lw: number;
  readonly lh: number;
  /** Smoothed light, three channels per block, 1 = as bright as a wall of lava. */
  readonly out: Float32Array;
  private src: Float32Array;
  private solid: Uint8Array;
  lit = false;

  constructor(w: number, h: number) {
    this.lw = (w >> SHIFT) + 1;
    this.lh = (h >> SHIFT) + 1;
    this.out = new Float32Array(this.lw * this.lh * 3);
    this.src = new Float32Array(this.lw * this.lh * 3);
    this.solid = new Uint8Array(this.lw * this.lh);
  }

  begin(): void { this.src.fill(0); this.solid.fill(0); this.lit = false; }

  add(x: number, y: number, r: number, g: number, b: number, s: number): void {
    const k = ((y >> SHIFT) * this.lw + (x >> SHIFT)) * 3;
    this.src[k] += r * s; this.src[k + 1] += g * s; this.src[k + 2] += b * s;
    this.lit = true;
  }

  block(x: number, y: number): void { this.solid[(y >> SHIFT) * this.lw + (x >> SHIFT)]++; }

  /** Spread the light and blend it into the last frame's, which hides the flicker of single flames. */
  finish(): void {
    const { lw, lh, src, out, solid } = this;
    if (this.lit) for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < lh; y++) { this.sweep(y * lw, 1, lw); this.sweep(y * lw + lw - 1, -1, lw); }
      for (let x = 0; x < lw; x++) { this.sweep(x, lw, lh); this.sweep((lh - 1) * lw + x, -lw, lh); }
    }
    for (let k = 0; k < out.length; k++) {
      const v = src[k];
      // Compress so a lake of lava glows without washing the picture out.
      out[k] = out[k] * 0.65 + (v / (1 + v * 0.7)) * 0.35;
      if (out[k] < 0.002) out[k] = 0; else this.lit = true;
    }
  }

  private sweep(from: number, step: number, n: number): void {
    const { src, solid } = this;
    let r = 0, g = 0, b = 0;
    for (let q = 0, j = from; q < n; q++, j += step) {
      const keep = 0.74 - 0.022 * solid[j], k = j * 3;
      r = src[k] += (r - src[k]) * keep * (r > src[k] ? 1 : 0.25);
      g = src[k + 1] += (g - src[k + 1]) * keep * (g > src[k + 1] ? 1 : 0.25);
      b = src[k + 2] += (b - src[k + 2]) * keep * (b > src[k + 2] ? 1 : 0.25);
    }
  }
}
