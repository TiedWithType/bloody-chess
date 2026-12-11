/**
 * Tempo czasu gry: zwolnienia przy egzekucjach, stop-klatki przy trafieniach,
 * przyspieszenie przy przewijaniu walki i tryb „szybkich walk”.
 */
export class GameClock {
  /** 1 = pełne walki, więcej = szybkie */
  base = 1;
  /** gracz przewija walkę dotknięciem */
  skip = false;
  private slowUntil = 0;
  private stopUntil = 0;

  get scale() {
    if (this.skip) return 6;
    const now = performance.now();
    if (now < this.stopUntil) return .05;
    return now < this.slowUntil ? this.base * .33 : this.base;
  }

  slow(seconds: number) { this.slowUntil = performance.now() + seconds * 1000; }
  hitStop(ms: number) { if (!this.skip) this.stopUntil = performance.now() + ms; }
}
