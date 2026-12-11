import { Game } from './game/Game.ts';

const game = new Game();
game.start();

// Uchwyt do testów automatycznych — tylko w `npm run dev`, nie trafia do builda.
if (import.meta.env.DEV) (window as unknown as { __game: unknown }).__game = game.debugHandle();
