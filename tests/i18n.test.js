import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { TEXT } from '../src/ui/i18n.ts';
import { buildVoiceLines } from '../src/audio/voice-manifest.ts';

// W testach (bez Vite) kwestie czytamy z dysku tak, jak robi to import.meta.glob.
const root = new URL('../voice/', import.meta.url);
const VOICE_LINES = buildVoiceLines(readdirSync(root, { recursive: true })
  .filter(f => f.endsWith('.txt'))
  .map(f => [`/voice/${f.replaceAll('\\', '/')}`, readFileSync(new URL(f, root), 'utf8')]));
// Egzekucje wszystkich skórek (mapy figura → egzekucja odczytane z kodu bez wczytywania modeli).
const FINISHERS = ['heroes/HeroesSkin.ts', 'legacy/LegacySkin.ts'].flatMap(file => {
  const source = readFileSync(new URL(`../src/skins/${file}`, import.meta.url), 'utf8');
  const map = source.match(/finishers[^=]*=\s*(\{[^}]+\})/)[1];
  return [...map.matchAll(/'(\w+)'/g)].map(m => m[1]);
});

const shape = value => value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? 'list' : shape(v)]))
  : typeof value;

test('polski i angielski mają te same klucze tekstów', () => {
  assert.deepEqual(shape(TEXT.en), shape(TEXT.pl));
});

test('każda egzekucja ma nazwę i okrzyk lektora w obu językach', () => {
  assert.equal(FINISHERS.length, 12);
  for (const lang of ['pl', 'en']) {
    for (const kind of new Set(FINISHERS)) {
      assert.ok(TEXT[lang].finisher[kind], `${lang}: nazwa ${kind}`);
      assert.ok(VOICE_LINES[lang][kind]?.length, `${lang}: okrzyk ${kind}`);
    }
  }
});

test('kwestie lektora mają te same rodzaje i pliki w obu językach', () => {
  assert.deepEqual(Object.keys(VOICE_LINES.en), Object.keys(VOICE_LINES.pl));
  for (const [lang, lines] of Object.entries(VOICE_LINES)) {
    for (const line of Object.values(lines).flat()) {
      assert.ok(existsSync(new URL(`../public/audio/voice/${lang}/${line.id}.mp3`, import.meta.url)), `${lang}/${line.id}.mp3`);
    }
  }
});
