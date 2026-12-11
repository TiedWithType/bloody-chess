#!/usr/bin/env node
/**
 * Nagrania lektora przez Gemini TTS. Bez zależności: Node 18+ i ffmpeg w PATH.
 *
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs pl en             # wszystkie kwestie
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs pl --only fight/2  # wybrane
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs --voices Dipper    # szukaj głosu w bibliotece
 *   opcje: --voice <nazwa|id>  --model <id>  --clean (bez efektu areny)
 *
 * Teksty: voice/<język>/<rodzaj>/<n>.txt, głos i model: voice/voices.json (pole "gemini").
 * Wynik: public/audio/voice/<język>/<rodzaj>/<n>.mp3 — ta sama obróbka co w gen.py (Piper).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const API = 'https://generativelanguage.googleapis.com/v1beta';
const KEY = process.env.GEMINI_API_KEY;
const VOICES = JSON.parse(readFileSync(join(ROOT, 'voice', 'voices.json'), 'utf8'));
const ARENA = readFileSync(join(ROOT, 'tools', 'voice', 'arena.filter'), 'utf8').trim();
const STYLE = {
  pl: 'Komentator areny walk: niski, potężny głos, dramatycznie i z energią, jak zapowiadacz pojedynków.',
  en: 'Fight arena announcer: deep, powerful voice, dramatic and energetic, like a fighting game announcer.',
};

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const clean = args.includes('--clean') && args.splice(args.indexOf('--clean'), 1);
const search = flag('--voices');
const voiceArg = flag('--voice');
const modelArg = flag('--model');
const onlyAt = args.indexOf('--only');
const only = onlyAt < 0 ? null : new Set(args.splice(onlyAt).slice(1));
const langs = args.length ? args : Object.keys(VOICES);

if (!KEY) { console.error('Brak GEMINI_API_KEY (klucz z https://aistudio.google.com/apikey).'); process.exit(1); }

async function api(path, init = {}) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(API + path, { ...init, headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json', ...init.headers } });
    const body = await response.json().catch(() => ({}));
    if (response.ok) return body;
    // Darmowy klucz ma limit zapytań na minutę: czekamy tyle, ile każe serwer.
    if (response.status === 429 && attempt < 6) {
      const hint = JSON.stringify(body).match(/"retryDelay":\s*"(\d+)/)?.[1];
      const seconds = Number(hint || 20 * (attempt + 1));
      console.log(`  limit zapytań, czekam ${seconds} s…`);
      await new Promise(r => setTimeout(r, seconds * 1000));
      continue;
    }
    throw new Error(`${response.status} ${body.error?.message || response.statusText}`);
  }
}

/** Nazwa z listy wbudowanych głosów albo identyfikator z biblioteki (wyszukiwanej po nazwie). */
async function resolveVoice(name) {
  if (/^voice(key)?_/.test(name)) return name;
  const { voices = [] } = await api(`/voices?search=${encodeURIComponent(name)}&page_size=50`);
  const match = voices.find(v => v.display_name?.toLowerCase() === name.toLowerCase() || v.id?.toLowerCase() === name.toLowerCase());
  return match?.id || name;
}

async function synthesize(text, voice, model, lang) {
  const body = {
    model,
    input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: STYLE[lang] || STYLE.en }] }] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  };
  const result = await api('/interactions', { method: 'POST', body: JSON.stringify(body) });
  const audio = (result.steps || []).filter(s => s.type === 'model_output').flatMap(s => s.content || []).filter(c => c.type === 'audio').pop();
  if (!audio?.data) throw new Error('odpowiedź bez dźwięku');
  return Buffer.from(audio.data, 'base64');
}

function* lines(lang) {
  const base = join(ROOT, 'voice', lang);
  for (const file of readdirSync(base, { recursive: true }).filter(f => f.endsWith('.txt')).sort()) {
    const id = relative(base, join(base, file)).replaceAll('\\', '/').slice(0, -4);
    if (!only || only.has(id)) yield [id, readFileSync(join(base, file), 'utf8').trim()];
  }
}

if (search) {
  const { voices = [] } = await api(`/voices?search=${encodeURIComponent(search)}&page_size=50`);
  for (const v of voices) console.log(`${v.id}\t${v.display_name}\t${v.language_code}\t${v.gender}\t${v.description || ''}`);
  if (!voices.length) console.log('Brak głosów pasujących do:', search);
  process.exit(0);
}

const tmp = mkdtempSync(join(tmpdir(), 'gemini-tts-'));
try {
  for (const lang of langs) {
    const config = VOICES[lang]?.gemini || {};
    const voice = await resolveVoice(voiceArg || config.voice || 'Charon');
    const model = modelArg || config.model || 'gemini-3.8-flash-tts';
    console.log(`${lang}: głos ${voice}, model ${model}`);
    for (const [id, text] of lines(lang)) {
      const wav = join(tmp, 'line.wav');
      writeFileSync(wav, await synthesize(text, voice, model, lang));
      const rate = readFileSync(wav).readUInt32LE(24);
      const out = join(ROOT, 'public', 'audio', 'voice', lang, `${id}.mp3`);
      mkdirSync(dirname(out), { recursive: true });
      const filter = clean ? 'loudnorm=I=-14:TP=-1.5:LRA=7' : ARENA.replace('asetrate=22050', `asetrate=${rate}`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', filter, '-ac', '1', '-ar', '44100', '-b:a', '64k', out]);
      console.log(`  ${id}: ${text}`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
