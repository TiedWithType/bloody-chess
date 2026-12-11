/**
 * Mierzy płynność przez pierwsze 90 klatek gry. Gdy mediana klatki przekracza ~26 ms (poniżej 38 kl./s),
 * wyłącza poświatę i obniża rozdzielczość — raz, bez skakania jakości w trakcie partii.
 */
export class QualityMonitor {
  bloom = true;
  private readonly frames: number[] = [];
  private decided = false;
  private readonly onDowngrade: () => void;

  constructor(onDowngrade: () => void) { this.onDowngrade = onDowngrade; }

  /** frameSeconds — czas klatki; active = gra jest na ekranie (bez menu, karta widoczna). */
  sample(frameSeconds: number, active: boolean) {
    if (this.decided || !active) return;
    this.frames.push(frameSeconds);
    if (this.frames.length < 90) return;
    this.decided = true;
    const sorted = [...this.frames].sort((a, b) => a - b);
    if (sorted[sorted.length >> 1] > 1 / 38) {
      this.bloom = false;
      this.onDowngrade();
    }
  }
}
