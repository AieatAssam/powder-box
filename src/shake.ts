/** Kicks the picture when something blows up. Does nothing for people who asked for less motion. */
export class Shake {
  private power = 0;
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  constructor(private node: HTMLElement) {}

  kick(radius: number): void {
    if (this.calm.matches || radius < 6) return;
    const p = Math.min(9, (radius - 4) * 0.28);
    if (p > this.power) {
      this.power = p;
      if (radius >= 16) navigator.vibrate?.(Math.min(60, radius * 1.5));
    }
  }

  frame(): void {
    if (this.power === 0) return;
    this.power = this.power < 0.4 ? 0 : this.power * 0.86;
    const r = (): number => (Math.random() * 2 - 1) * this.power;
    this.node.style.translate = this.power === 0 ? '' : `${r()}px ${r()}px`;
  }
}
