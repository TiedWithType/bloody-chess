/**
 * Kwestie lektora prosto z plików voice/<język>/<rodzaj>/<n>.txt (wczytane przez Vite przy budowaniu).
 * Nowa kwestia = nowy plik .txt (+ nagranie mp3); instrukcja w voice/README.md.
 */
import { buildVoiceLines } from './voice-manifest.ts';

export type { VoiceKind, VoiceLine } from './voice-manifest.ts';

const files = import.meta.glob<string>('/voice/*/*/*.txt', { query: '?raw', import: 'default', eager: true });

export const VOICE_LINES = buildVoiceLines(Object.entries(files));
