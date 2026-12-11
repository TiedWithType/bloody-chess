import type { Language } from '../ui/i18n.ts';
import type { SoundEngine } from './SoundEngine.ts';
import { VOICE_LINES, type VoiceKind, type VoiceLine } from './voice-lines.ts';

/**
 * Lektor areny. Okrzyki odtwarza z nagrań (public/audio/voice/<język>/<rodzaj>/<n>.mp3) przez WebAudio —
 * brzmią tak samo na każdym telefonie. Kwestię bez nagrania czyta synteza mowy telefonu.
 * Ważniejsza kwestia nie jest przerywana mniej ważną; efekty są ściszane, gdy lektor mówi.
 */
const voiceUrl = (lang: string, id: string) => `${import.meta.env?.BASE_URL ?? '/'}audio/voice/${lang}/${id}.mp3`;
const SPEECH_LANG: Record<Language, string> = { pl: 'pl-PL', en: 'en-US' };

/** 1 – komentarz, 2 – egzekucja, 3 – koniec partii */
export type Priority = 1 | 2 | 3;

export class Announcer {
  enabled = true;
  private language: Language = 'pl';
  private readonly sound: SoundEngine;
  private readonly onSpeaking: (speaking: boolean) => void;
  private readonly synth: SpeechSynthesis | null = typeof window !== 'undefined' ? window.speechSynthesis : null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loaded = new Map<Language, Promise<void>>();
  private output: GainNode | null = null;
  private current: AudioBufferSourceNode | null = null;
  private priority = 0;
  private lastLine: Partial<Record<VoiceKind, string>> = {};
  private systemVoice: SpeechSynthesisVoice | null = null;
  private unlocked = false;

  constructor(sound: SoundEngine, onSpeaking: (speaking: boolean) => void) {
    this.sound = sound;
    this.onSpeaking = onSpeaking;
    if (this.synth) {
      this.pickSystemVoice();
      this.synth.addEventListener?.('voiceschanged', () => this.pickSystemVoice());
    }
  }

  get speaking() { return !!this.current || !!this.synth?.speaking; }

  /** Zmienia język okrzyków; nagrania nowego języka dociągamy w tle. */
  setLanguage(lang: Language) {
    if (!VOICE_LINES[lang]) return;
    this.language = lang;
    this.lastLine = {};
    if (this.synth) this.pickSystemVoice();
    if (this.sound.ctx) this.loadClips(lang);
  }

  /** Przy geście użytkownika: tworzy AudioContext, wczytuje nagrania i odblokowuje mowę. */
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

  /** Okrzyk danego rodzaju (losowa kwestia, bez powtórzenia poprzedniej). Zwraca jej tekst. */
  announce(kind: VoiceKind, { priority = 1 as Priority } = {}) {
    const line = this.pick(kind);
    if (!line || !this.enabled) return line?.text;
    if (this.speaking && priority < this.priority) return line.text;
    this.stop();
    const buffer = this.buffers.get(`${this.language}/${line.id}`);
    if (buffer) this.playBuffer(buffer, priority);
    else this.speakSystem(line.text, priority);
    return line.text;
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

  private pick(kind: VoiceKind): VoiceLine | null {
    const options = VOICE_LINES[this.language]?.[kind];
    if (!options?.length) return null;
    let line = options[Math.floor(Math.random() * options.length)];
    if (options.length > 1 && line.id === this.lastLine[kind]) line = options[(options.indexOf(line) + 1) % options.length];
    this.lastLine[kind] = line.id;
    return line;
  }

  private pickSystemVoice() {
    const voices = this.synth!.getVoices().filter(voice => voice.lang?.toLowerCase().startsWith(this.language));
    const score = (voice: SpeechSynthesisVoice) => (/krzysztof|jacek|adam|marek|daniel|guy|david|male/i.test(voice.name) ? 4 : 0)
      + (/google|natural|neural|online/i.test(voice.name) ? 2 : 0);
    this.systemVoice = voices.sort((a, b) => score(b) - score(a))[0] || null;
  }

  private loadClips(lang: Language) {
    const existing = this.loaded.get(lang);
    if (existing) return existing;
    const ctx = this.sound.ctx!;
    if (!this.output) {
      this.output = ctx.createGain();
      this.output.gain.value = .9;
      // Lektor idzie przez limiter na końcu toru: nie przesteruje się razem z efektami.
      this.output.connect(this.sound.limiter || ctx.destination);
    }
    const load = async (id: string) => {
      const response = await fetch(voiceUrl(lang, id));
      if (!response.ok) throw new Error(String(response.status));
      this.buffers.set(`${lang}/${id}`, await ctx.decodeAudioData(await response.arrayBuffer()));
    };
    const ids = Object.values(VOICE_LINES[lang] ?? {}).flat().map(line => line.id);
    const loading = Promise.all(ids.map(id => load(id).catch(() => { /* brak nagrania: przeczyta synteza mowy */ }))).then(() => {});
    this.loaded.set(lang, loading);
    return loading;
  }

  private playBuffer(buffer: AudioBuffer, priority: number) {
    const ctx = this.sound.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output!);
    source.onended = () => {
      if (this.current !== source) return;
      this.current = null;
      this.priority = 0;
      this.onSpeaking(false);
    };
    this.current = source;
    this.priority = priority;
    this.onSpeaking(true);
    source.start(ctx.currentTime + .03);
  }

  private speakSystem(text: string, priority: number) {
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
      this.synth!.speak(utterance);
    };
    if (this.synth.speaking || this.synth.pending) { this.synth.cancel(); setTimeout(speak, 60); }
    else speak();
  }
}
