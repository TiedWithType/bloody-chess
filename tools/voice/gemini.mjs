#!/usr/bin/env node
/**
 * Nagrania lektora przez Gemini TTS. Bez zależności: Node 18+ i ffmpeg w PATH.
 *
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs pl en             # dograj brakujące / zmienione kwestie
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs pl --only fight/2  # wybrane (nagrywa ponownie)
 *   GEMINI_API_KEY=... node tools/voice/gemini.mjs --voices Fenrir    # szukaj głosu w bibliotece
 *   opcje: --voice <nazwa|id>  --model <id>  --clean (bez efektu areny)  --publish-partial
 *
 * Teksty: voice/<język>/<rodzaj>/<n>.txt, głos i modele: voice/voices.json (pole "gemini").
 *
 * Darmowy klucz ma dzienny limit nagrań na model, dlatego skrypt:
 *  - zbiera nagrania w voice/.gemini/<język>/ (poza repozytorium) z manifestem tekst + głos,
 *  - pomija kwestie już nagrane tym samym głosem (wystarczy uruchamiać go codziennie),
 *  - po wyczerpaniu limitu jednego modelu przechodzi na kolejny z listy "models",
 *  - kopiuje nagrania do public/audio/voice/<język>/ dopiero, gdy cały język jest gotowy
 *    (żeby w grze nie mieszały się dwa głosy); --publish-partial kopiuje od razu.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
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

const INLINE_STYLE = {
  pl: 'Powiedz niskim, potężnym głosem komentatora areny walk, dramatycznie i z energią',
  en: 'Say in a deep, powerful fight arena announcer voice, dramatic and energetic',
};

const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const takeFlag = name => args.includes(name) && !!args.splice(args.indexOf(name), 1);
const clean = takeFlag('--clean');
const publishPartial = takeFlag('--publish-partial');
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
    // Limit dzienny: czekanie nic nie da — przechodzimy na inny model.
    if (response.status === 429 && /per day/i.test(body.error?.message || '')) throw new DailyLimit(body.error.message);
    // Limit na minutę: czekamy tyle, ile każe serwer.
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

class DailyLimit extends Error {}

/** Nazwa z listy wbudowanych głosów albo identyfikator z biblioteki (wyszukiwanej po nazwie). */
async function resolveVoice(name) {
  if (/^voice(key)?_/.test(name)) return name;
  const { voices = [] } = await api(`/voices?search=${encodeURIComponent(name)}&page_size=50`);
  const match = voices.find(v => v.display_name?.toLowerCase() === name.toLowerCase() || v.id?.toLowerCase() === name.toLowerCase());
  return match?.id || name;
}

async function synthesize(text, voice, model, lang) {
  const style = STYLE[lang] || STYLE.en;
  // Starsze modele (3.1) nie znają adnotacji speech_metadata — styl idzie wtedy jako polecenie przed tekstem.
  const inline = /-3\.1-|-2\.5-/.test(model);
  const content = inline
    ? { type: 'text', text: `${INLINE_STYLE[lang] || INLINE_STYLE.en}: ${text}` }
    : { type: 'text', text, annotations: [{ type: 'speech_metadata', style }] };
  const body = {
    model,
    input: [{ type: 'user_input', content: [content] }],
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
let exhausted = false;
try {
  for (const lang of langs) {
    const config = VOICES[lang]?.gemini || {};
    const voice = await resolveVoice(voiceArg || config.voice || 'Charon');
    const models = modelArg ? [modelArg] : config.models || [config.model || 'gemini-3.8-flash-tts'];
    const stage = join(ROOT, 'voice', '.gemini', lang);
    const manifestPath = join(stage, 'manifest.json');
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
    const all = [...lines(lang)];
    const todo = all.filter(([id, text]) => only ? only.has(id) : manifest[id]?.text !== text || manifest[id]?.voice !== voice);
    console.log(`${lang}: głos ${voice}, gotowe ${all.length - todo.length}/${all.length}`);
    for (const [id, text] of todo) {
      if (exhausted) break;
      let audio = null;
      while (!audio && models.length) {
        try { audio = await synthesize(text, voice, models[0], lang); } catch (error) {
          if (!(error instanceof DailyLimit)) throw error;
          console.log(`  ${models[0]}: dzienny limit wyczerpany`);
          models.shift();
        }
      }
      if (!audio) { exhausted = true; break; }
      // Zwykle WAV z nagłówkiem; starsze modele oddają surowe PCM (16 bit, mono, 24 kHz).
      const isWav = audio.subarray(0, 4).toString() === 'RIFF';
      const wav = join(tmp, isWav ? 'line.wav' : 'line.pcm');
      writeFileSync(wav, audio);
      const rate = isWav ? audio.readUInt32LE(24) : 24000;
      const input = isWav ? ['-i', wav] : ['-f', 's16le', '-ar', '24000', '-ac', '1', '-i', wav];
      const out = join(stage, `${id}.mp3`);
      mkdirSync(dirname(out), { recursive: true });
      const filter = clean ? 'loudnorm=I=-14:TP=-1.5:LRA=7' : ARENA.replace('asetrate=22050', `asetrate=${rate}`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...input, '-af', filter, '-ac', '1', '-ar', '44100', '-b:a', '64k', out]);
      manifest[id] = { text, voice };
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      console.log(`  ${id}: ${text}  (${models[0]})`);
    }
    const ready = all.filter(([id, text]) => manifest[id]?.text === text && manifest[id]?.voice === voice);
    if (ready.length === all.length || publishPartial) {
      for (const [id] of ready) {
        const target = join(ROOT, 'public', 'audio', 'voice', lang, `${id}.mp3`);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(stage, `${id}.mp3`), target);
      }
      console.log(`${lang}: ${ready.length} nagrań skopiowanych do public/audio/voice/${lang}/`);
    } else {
      console.log(`${lang}: brakuje ${all.length - ready.length} nagrań — język trafi do gry, gdy będzie komplet.`);
    }
  }
  if (exhausted) console.log('Dzienne limity wszystkich modeli wyczerpane. Uruchom skrypt ponownie jutro — dogra resztę.');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
