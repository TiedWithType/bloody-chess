import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { TEXT } from '../js/i18n.js';
import { VOICE_LINES } from '../js/audio/voice-lines.js';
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
