import { VOICE_LINES } from './voice-lines.js';

/**
 * Lektor areny.
 * - Stałe okrzyki odtwarza z nagrań (audio/voice/<język>/<rodzaj>/<n>.mp3) przez WebAudio — brzmią tak samo
 *   na każdym telefonie i nie zależą od głosów systemu.
 * - Tekst dynamiczny (komentarz AI) czyta głosem Claude'a (możliwość `tts` artefaktu),
 *   a gdy jej nie ma — systemową syntezą mowy.
 * - Ważniejsza kwestia nie jest przerywana mniej ważną; efekty są ściszane, gdy lektor mówi.
 */
// Pliki leżą w public/audio/voice/<język>/<rodzaj> — Vite kopiuje je bez zmian do katalogu wyjściowego.
const VOICE_URL = (lang, id) => `${import.meta.env?.BASE_URL ?? '/'}audio/voice/${lang}/${id}.mp3`;
const SPEECH_LANG = { pl: 'pl-PL', en: 'en-US' };

export class Announcer {
  constructor({ sound, onSpeaking } = {}) {
    this.sound = sound;
    this.onSpeaking = onSpeaking || (() => {});
    this.synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    this.enabled = true;
    this.language = 'pl';
    this.buffers = new Map();
    this.loaded = new Map();
    this.current = null;
    this.priority = 0;
    this.lastLine = {};
    this.aiVoice = null;
    this.systemVoice = null;
    this.unlocked = false;
    if (this.synth) {
      this.pickSystemVoice();
      this.synth.addEventListener?.('voiceschanged', () => this.pickSystemVoice());
    }
  }

  pickSystemVoice() {
    const voices = this.synth.getVoices().filter(voice => voice.lang?.toLowerCase().startsWith(this.language));
    const score = voice => (/krzysztof|jacek|adam|marek|daniel|guy|david|male/i.test(voice.name) ? 4 : 0)
      + (/google|natural|neural|online/i.test(voice.name) ? 2 : 0);
    this.systemVoice = voices.sort((a, b) => score(b) - score(a))[0] || null;
  }

  /** Zmienia język okrzyków; nagrania nowego języka dociągamy w tle. */
  setLanguage(lang) {
    if (!VOICE_LINES[lang]) return;
    this.language = lang;
    this.lastLine = {};
    if (this.synth) this.pickSystemVoice();
    if (this.sound.ctx) this.loadClips(lang);
  }

  /** Wywoływane przy geście użytkownika: tworzy AudioContext i wczytuje nagrania. */
  unlock() {
    this.sound.init();
    if (this.sound.ctx) this.loadClips(this.language);
    if (this.synth && !this.unlocked) {
      this.unlocked = true;
      const warmup = new SpeechSynthesisUtterance(' ');
      warmup.volume = 0;
      this.synth.speak(warmup);
    }
  }

  loadClips(lang) {
    if (this.loaded.has(lang)) return this.loaded.get(lang);
    const ctx = this.sound.ctx;
    if (!this.output) {
      this.output = ctx.createGain();
      this.output.gain.value = .9;
      // Lektor idzie przez limiter na końcu toru: nie przesteruje się razem z efektami.
      this.output.connect(this.sound.limiter || ctx.destination);
    }
    const ids = Object.values(VOICE_LINES[lang]).flat().map(line => line.id);
    const load = async id => {
      const response = await fetch(VOICE_URL(lang, id));
      if (!response.ok) throw new Error(response.status);
      this.buffers.set(`${lang}/${id}`, await ctx.decodeAudioData(await response.arrayBuffer()));
    };
    const loading = Promise.all(ids.map(id => load(id).catch(() => {})));
    this.loaded.set(lang, loading);
    return loading;
  }

  playBuffer(buffer, priority) {
    const source = this.sound.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    source.onended = () => {
      if (this.current !== source) return;
      this.current = null;
      this.priority = 0;
      this.onSpeaking(false);
    };
    this.current = source;
    this.priority = priority;
    this.onSpeaking(true);
    source.start(this.sound.ctx.currentTime + .03);
  }

  get speaking() { return !!this.current || !!this.synth?.speaking; }

  pick(kind) {
    const options = VOICE_LINES[this.language][kind];
    if (!options) return null;
    let line = options[Math.floor(Math.random() * options.length)];
    if (options.length > 1 && line.id === this.lastLine[kind]) line = options[(options.indexOf(line) + 1) % options.length];
    this.lastLine[kind] = line.id;
    return line;
  }

  /** Okrzyk z nagrań. priority: 1 – komentarz, 2 – egzekucja, 3 – koniec partii. */
  announce(kind, { priority = 1 } = {}) {
    const line = this.pick(kind);
    if (!line || !this.enabled) return line?.text;
    if (this.speaking && priority < this.priority) return line.text;
    this.stop();
    const buffer = this.buffers.get(`${this.language}/${line.id}`);
    if (!buffer) { this.speakSystem(line.text, priority); return line.text; }
    this.playBuffer(buffer, priority);
    return line.text;
  }

  /** Tekst dynamiczny (komentarz AI). Czeka, aż skończy się bieżący okrzyk. */
  async sayText(text) {
    if (!this.enabled || !text) return;
    for (let i = 0; i < 40 && this.speaking; i++) await new Promise(r => setTimeout(r, 150));
    if (this.aiVoice) {
      this.onSpeaking(true);
      try { await this.aiVoice.speak(text, { language: this.language, voice: 'rounded' }); return; }
      catch { /* odmowa, limit albo przerwanie: spróbuj syntezy systemu */ }
      finally { this.onSpeaking(false); }
    }
    this.speakSystem(text, 1);
  }

  speakSystem(text, priority) {
    if (!this.synth) return;
    const speak = () => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = SPEECH_LANG[this.language];
      if (this.systemVoice) utterance.voice = this.systemVoice;
      utterance.pitch = .6;
      utterance.rate = .92;
      utterance.onstart = () => this.onSpeaking(true);
      utterance.onend = utterance.onerror = () => { this.priority = 0; this.onSpeaking(false); };
      this.priority = priority;
      this.synth.speak(utterance);
    };
    if (this.synth.speaking || this.synth.pending) { this.synth.cancel(); setTimeout(speak, 60); }
    else speak();
  }

  stop() {
    if (this.current) {
      const source = this.current;
      this.current = null;
      try { source.stop(); } catch { /* już zatrzymane */ }
    }
    this.synth?.cancel();
    this.priority = 0;
    this.onSpeaking(false);
  }

  cancel() {
    this.stop();
    try { this.aiVoice?.stop(); } catch { /* brak */ }
  }
}
