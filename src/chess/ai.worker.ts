/// <reference lib="webworker" />
// Liczy ruch komputera poza głównym wątkiem, żeby animacje nie zamarzały.
import { chooseComputerMove, LEVELS, type Level, type Position } from './engine.ts';

export interface AiRequest { id: number; position: Position; level: Level }

self.onmessage = ({ data }: MessageEvent<AiRequest>) => {
  self.postMessage({ id: data.id, move: chooseComputerMove(data.position, LEVELS[data.level] ?? LEVELS.normal) });
};
