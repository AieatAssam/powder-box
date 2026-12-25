/** Turns display frames into simulation ticks, so the world runs at the same pace on 60, 90 and 120 Hz screens. */
export class Clock {
  static readonly TICK_MS = 1000 / 60;
  private last = -1;
  private owed = 0;

  /** Ticks to run now at `speed` times normal. A slow device falls behind instead of piling up work. */
  ticks(now: number, speed: number): number {
    let dt = this.last < 0 ? Clock.TICK_MS : now - this.last;
    this.last = now;
    if (Math.abs(dt - Clock.TICK_MS) < 2.5) dt = Clock.TICK_MS; // a 60 Hz screen gets exactly one tick per frame
    this.owed += (dt / Clock.TICK_MS) * speed;
    const n = Math.floor(this.owed + 1e-6);
    this.owed = Math.max(0, this.owed - n);
    return Math.min(n, speed * 2, 8);
  }
}
