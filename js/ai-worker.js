// Liczy ruch komputera poza głównym wątkiem, żeby animacje nie zamarzały.
import { chooseComputerMove, LEVELS } from './chess-engine.js';

self.onmessage = ({ data }) => {
  self.postMessage({ id: data.id, move: chooseComputerMove(data.position, LEVELS[data.level] || LEVELS.normal) });
};
