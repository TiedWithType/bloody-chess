import { LEVELS, type Level, type Move, type Position } from '../chess/engine.ts';
import type { AiRequest } from '../chess/ai.worker.ts';

/**
 * Przeciwnik komputerowy. Liczy w osobnym wątku (animacje nie zamarzają na telefonie)
 * i „myśli” co najmniej tyle, ile przewiduje poziom — gracz widzi namysł, nie natychmiastowy ruch.
 */
export class ComputerPlayer {
  private readonly worker = new Worker(new URL('../chess/ai.worker.ts', import.meta.url), { type: 'module' });
  private request = 0;
  private readonly pending = new Map<number, (move: Move | null) => void>();

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<{ id: number; move: Move | null }>) => {
      this.pending.get(data.id)?.(data.move);
      this.pending.delete(data.id);
    };
  }

  /** Ruch dla pozycji; null, gdy go nie ma albo prośbę anulowano (cancel). */
  async think(position: Position, level: Level): Promise<Move | null> {
    const id = ++this.request;
    const [min, max] = LEVELS[level].think;
    const minimum = new Promise(resolve => setTimeout(resolve, (min + Math.random() * (max - min)) * 1000));
    const move = new Promise<Move | null>(resolve => {
      this.pending.set(id, resolve);
      this.worker.postMessage({ id, position, level } satisfies AiRequest);
    });
    const [result] = await Promise.all([move, minimum]);
    return id === this.request ? result : null;
  }

  /** Porzuca bieżący namysł (nowa partia). */
  cancel() { this.request++; }
}
