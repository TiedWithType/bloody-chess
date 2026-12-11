import { Announcer } from './Announcer.ts';
import { SoundEngine } from './SoundEngine.ts';

/** Fasada dźwięku: generowane efekty (`sound`) i lektor (`announcer`). */
export class AudioManager {
  readonly sound: SoundEngine;
  readonly announcer: Announcer;

  constructor(random: (a?: number, b?: number) => number) {
    this.sound = new SoundEngine(random);
    this.announcer = new Announcer(this.sound, speaking => this.sound.duck(speaking));
  }

  /** Przy każdym geście użytkownika: uruchamia AudioContext, nagrania i mowę. */
  unlock() { this.announcer.unlock(); }

  setEnabled(on: boolean) {
    this.sound.init();
    this.sound.setOn(on);
    this.announcer.enabled = on;
    if (!on) this.announcer.stop();
  }
}
