import { createAudio } from '../audio.js';
import { Announcer } from './Announcer.js';

/** Fasada dźwięku: syntezatory efektów (`sound`) i lektor (`announcer`). */
export class AudioManager {
  constructor(random) {
    this.sound = createAudio(random).S;
    this.announcer = new Announcer({ sound: this.sound, onSpeaking: speaking => this.sound.duck(speaking) });
  }

  /** Wywoływane przy każdym geście użytkownika: uruchamia AudioContext, nagrania i mowę. */
  unlock() { this.announcer.unlock(); }

  setEnabled(on) {
    this.sound.init();
    this.sound.setOn(on);
    this.announcer.enabled = on;
    if (!on) this.announcer.cancel();
  }
}
