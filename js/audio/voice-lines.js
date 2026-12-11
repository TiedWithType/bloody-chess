/**
 * Kwestie lektora prosto z plików voice/<język>/<rodzaj>/<n>.txt (wczytane przez Vite przy budowaniu).
 * Nagranie danej kwestii: public/audio/voice/<język>/<rodzaj>/<n>.mp3.
 * Nowa kwestia = nowy plik .txt (+ nagranie); bez nagrania czyta ją synteza mowy systemu.
 */
import { buildVoiceLines } from './voice-manifest.js';

const files = import.meta.glob('/voice/*/*/*.txt', { query: '?raw', import: 'default', eager: true });

export const VOICE_LINES = buildVoiceLines(Object.entries(files));
