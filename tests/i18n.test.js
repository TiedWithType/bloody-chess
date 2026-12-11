import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { TEXT } from '../js/i18n.js';
import { buildVoiceLines } from '../js/audio/voice-manifest.js';

// W testach (bez Vite) kwestie czytamy z dysku tak, jak robi to import.meta.glob.
const root = new URL('../voice/', import.meta.url);
const VOICE_LINES = buildVoiceLines(readdirSync(root, { recursive: true })
  .filter(f => f.endsWith('.txt'))
  .map(f => [`/voice/${f.replaceAll('\\', '/')}`, readFileSync(new URL(f, root), 'utf8')]));
import { FINISHER } from '../js/game/CombatEffects.js';

const shape = value => value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, Array.isArray(v) ? 'list' : shape(v)]))
  : typeof value;

test('polski i angielski mają te same klucze tekstów', () => {
  assert.deepEqual(shape(TEXT.en), shape(TEXT.pl));
});

test('każda egzekucja ma nazwę i okrzyk lektora w obu językach', () => {
  for (const lang of ['pl', 'en']) {
    for (const kind of Object.values(FINISHER)) {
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
