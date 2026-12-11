/**
 * Dobiera jakość do telefonu. Zaczyna od pełnej (okluzja + poświata) i mierzy medianę czasu klatki
 * przez 90 klatek gry. Gdy przekracza ~26 ms (poniżej 38 kl./s), obniża jakość o poziom i mierzy dalej:
 * najpierw wyłącza okluzję, potem poświatę i zmniejsza rozdzielczość. Gdy jest płynnie, przestaje mierzyć.
 * Nigdy nie podnosi z powrotem — jakość nie skacze w trakcie partii.
 */
export class QualityMonitor {
  /** 2 – okluzja i poświata, 1 – poświata, 0 – bez efektów */
  level = 2;
  private frames: number[] = [];
  private settled = false;
  private readonly onLowest: () => void;

  constructor(onLowest: () => void) { this.onLowest = onLowest; }

  get bloom() { return this.level >= 1; }

  /** frameSeconds — czas klatki; active = gra jest na ekranie (bez menu, karta widoczna). */
  sample(frameSeconds: number, active: boolean) {
    if (this.settled || !active) return;
    this.frames.push(frameSeconds);
    if (this.frames.length < 90) return;
    const sorted = this.frames.sort((a, b) => a - b);
    this.frames = [];
    if (sorted[sorted.length >> 1] <= 1 / 38) {
      this.settled = true;
      return;
    }
    this.level--;
    if (this.level === 0) {
      this.settled = true;
      this.onLowest();
    }
  }
}
