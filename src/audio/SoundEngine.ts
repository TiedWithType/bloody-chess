/**
 * Generowane efekty dźwiękowe gry (WebAudio, bez plików).
 *
 * Przeciw trzaskom:
 *  1. dźwięki planujemy z wyprzedzeniem LOOKAHEAD — na Androidzie wątek audio bywa już za currentTime
 *     i narastanie głośności przeskakiwało od zera do szczytu (klik);
 *  2. miks ma zapas głośności, kompresor i limiter na końcu toru (wspólny z lektorem);
 *  3. limit jednoczesnych głosów i dławienie powtarzających się dźwięków (kroki, uderzenia szczątków).
 */
const LOOKAHEAD = .035;
const MAX_VOICES = 40;
const LEVEL = .62;

interface NoiseOptions { type?: BiquadFilterType; f0?: number; f1?: number; Q?: number; a?: number; pk?: number; wet?: number }
interface ToneOptions { type?: OscillatorType; f0?: number; f1?: number; a?: number; pk?: number; wet?: number }

export class SoundEngine {
  ctx: AudioContext | null = null;
  /** limiter na końcu toru — podłącza się do niego także lektor */
  limiter: DynamicsCompressorNode | null = null;
  on = true;
  private master: GainNode | null = null;
  private reverb: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private active = 0;
  private readonly lastPlayed: Record<string, number> = {};

  private readonly random: (a?: number, b?: number) => number;

  constructor(random: (a?: number, b?: number) => number) { this.random = random; }

  /** Tworzy AudioContext przy pierwszym geście użytkownika (wcześniej przeglądarka go blokuje). */
  init() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume?.();
      return;
    }
    const Context = window.AudioContext || (window as any).webkitAudioContext;
    if (!Context) return;
    try {
      let c: AudioContext;
      try { c = new Context({ latencyHint: 'balanced' }); } catch { c = new Context(); }
      this.ctx = c;
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = .001; limiter.release.value = .12;
      limiter.connect(c.destination);
      this.limiter = limiter;
      const compressor = c.createDynamicsCompressor();
      compressor.threshold.value = -16; compressor.knee.value = 8; compressor.ratio.value = 5; compressor.attack.value = .004; compressor.release.value = .25;
      compressor.connect(limiter);
      this.master = c.createGain();
      this.master.gain.value = this.on ? LEVEL : 0;
      this.master.connect(compressor);

      // Pogłos lochu: zanikający szum jako odpowiedź impulsowa.
      const length = c.sampleRate * 1.6 | 0, impulse = c.createBuffer(1, length, c.sampleRate);
      const data = impulse.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
      const convolver = c.createConvolver();
      convolver.buffer = impulse;
      this.reverb = c.createGain();
      this.reverb.gain.value = .45;
      this.reverb.connect(convolver);
      convolver.connect(this.master);

      const noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.noiseBuffer = noise;

      // Tło: niski, falujący dron lochu.
      const lowpass = c.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 170;
      const drone = c.createGain();
      drone.gain.value = .05;
      lowpass.connect(drone);
      drone.connect(this.master);
      for (const frequency of [55, 55.35, 82.6]) {
        const osc = c.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = frequency;
        osc.connect(lowpass);
        osc.start();
      }
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = .07;
      depth.gain.value = 70;
      lfo.connect(depth);
      depth.connect(lowpass.frequency);
      lfo.start();
    } catch {
      this.ctx = null;
    }
  }

  /** Ściszenie efektów, gdy mówi lektor — żeby słowa nie ginęły pod krzykami. */
  duck(speaking: boolean) { this.rampMaster(this.on ? (speaking ? LEVEL * .4 : LEVEL) : 0, .08); }

  setOn(on: boolean) {
    this.on = on;
    this.rampMaster(on ? LEVEL : 0, .05);
  }

  /** Płynna zmiana głośności (skok wartości daje klik). */
  private rampMaster(value: number, time: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(value, t, time);
  }

  // ===== Efekty =====

  step() { if (this.can() && !this.throttled('step', 70)) { const t = this.time(); this.noise(t, .05, { f0: 500, f1: 200, pk: .12, wet: .2 }); this.tone(t, .06, { f0: 95, f1: 60, pk: .1, wet: 0 }); } }
  select() { if (this.can()) { const t = this.time(); this.tone(t, .12, { type: 'triangle', f0: 520, pk: .08 }); this.tone(t + .05, .15, { type: 'triangle', f0: 780, pk: .06 }); } }
  whoosh(k = 1) { if (this.can()) this.noise(this.time(), .18 / k, { f0: 280, f1: 2600, Q: 1.4, pk: .45, a: .09 / k, wet: .15 }); }

  clang() {
    if (!this.can()) return;
    const t = this.time();
    for (const f of [620, 1410, 2230, 3170, 4400]) this.tone(t, this.random(.6, 1.1), { f0: f * this.random(.97, 1.03), pk: .1, wet: .5 });
    this.noise(t, .04, { type: 'highpass', f0: 4000, pk: .5 });
  }

  slice() {
    if (!this.can()) return;
    const t = this.time();
    this.noise(t, .13, { type: 'highpass', f0: 2500, f1: 7000, pk: .45, wet: .2 });
    this.tone(t, .1, { type: 'sawtooth', f0: 900, f1: 180, pk: .08 });
  }

  splat(big = 1) {
    if (!this.can()) return;
    const t = this.time();
    this.noise(t, .35 * big, { type: 'lowpass', f0: 1100, f1: 160, pk: .85, a: .002, wet: .25 });
    for (let i = 0; i < 5; i++) this.noise(t + this.random(.05, .4) * big, .06, { type: 'lowpass', f0: this.random(400, 900), pk: .3, wet: .3 });
  }

  crunch() {
    if (!this.can()) return;
    const t = this.time();
    for (let i = 0; i < 12; i++) this.noise(t + i * this.random(.015, .035), .03, { f0: this.random(1000, 2800), Q: 3, pk: .55, wet: .15 });
    this.thud(1);
  }

  thud(volume = 1) {
    if (!this.can() || (volume < .5 && this.throttled('thud', 60))) return;
    const t = this.time();
    this.tone(t, .35, { f0: 140, f1: 38, pk: .7 * volume, wet: .2 });
    this.noise(t, .14, { type: 'lowpass', f0: 320, pk: .45 * volume, wet: .2 });
  }

  boom() {
    if (!this.can()) return;
    const t = this.time();
    this.tone(t, 1.3, { f0: 85, f1: 24, pk: 1, wet: .6 });
    this.noise(t, 1, { type: 'lowpass', f0: 500, f1: 50, pk: .8, wet: .6 });
  }

  grunt(white: boolean) { if (this.can()) { const base = white ? 150 : 105; this.voice(this.time(), .24, base, base * .7, .4, [600, 1050], 6); } }

  scream(white: boolean, long = false) {
    if (!this.can()) return;
    const t = this.time(), base = white ? 560 : 410, duration = long ? 1.6 : .9;
    this.voice(t, duration, base, base * .5, .32, [800, 1250, 2600]);
    this.noise(t, duration, { f0: 1600, Q: 2, pk: .06, wet: .4 });
  }

  rise(white: boolean) { if (this.can()) { const base = white ? 330 : 250; this.voice(this.time(), 1.5, base, base * 2.4, .3, [800, 1300, 2700], 30); } }

  magic() {
    if (!this.can()) return;
    const t = this.time();
    for (let i = 0; i < 6; i++) this.tone(t + i * .12, .9, { type: 'triangle', f0: 300 * (i + 1) * .7, f1: 300 * (i + 1) * 1.4, pk: .06, wet: .8 });
    this.noise(t, 1.2, { type: 'highpass', f0: 800, f1: 6000, pk: .12, a: .4, wet: .6 });
  }

  gong() { if (this.can()) { const t = this.time(); for (const f of [98, 196.5, 293, 415, 587]) this.tone(t, 2.6, { f0: f, pk: .16, wet: .8 }); } }

  // ===== Klocki syntezy =====

  private can() { return this.on && !!this.ctx && this.active < MAX_VOICES; }
  private time() { return this.ctx!.currentTime + LOOKAHEAD; }

  /** Ten sam rodzaj dźwięku najwyżej raz na `ms` milisekund. */
  private throttled(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.lastPlayed[key] || 0) < ms) return true;
    this.lastPlayed[key] = now;
    return false;
  }

  private track(source: AudioScheduledSourceNode) {
    this.active++;
    source.onended = () => { this.active--; };
  }

  private output(node: AudioNode, wet: number) {
    node.connect(this.master!);
    if (wet) {
      const send = this.ctx!.createGain();
      send.gain.value = wet;
      node.connect(send);
      send.connect(this.reverb!);
    }
  }

  /** Obwiednia wykładnicza; minimalne narastanie 6 ms (krótsze klika). */
  private envelope(gain: GainNode, t0: number, attack: number, decay: number, peak: number) {
    attack = Math.max(attack, .006);
    gain.gain.value = 0;
    gain.gain.setValueAtTime(.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, t0 + attack + decay);
  }

  private noise(t0: number, duration: number, o: NoiseOptions = {}) {
    const c = this.ctx!, source = c.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = o.type || 'bandpass';
    filter.Q.value = o.Q || 1;
    filter.frequency.setValueAtTime(o.f0 || 1000, t0);
    filter.frequency.exponentialRampToValueAtTime(o.f1 || o.f0 || 1000, t0 + duration);
    const gain = c.createGain();
    this.envelope(gain, t0, o.a || .004, duration, o.pk || .4);
    source.connect(filter);
    filter.connect(gain);
    this.output(gain, o.wet ?? .3);
    this.track(source);
    source.start(t0, this.random(1.5));
    source.stop(t0 + Math.max(o.a || .004, .006) + duration + .05);
  }

  private tone(t0: number, duration: number, o: ToneOptions = {}) {
    const c = this.ctx!, osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0 || 440, t0);
    osc.frequency.exponentialRampToValueAtTime(o.f1 || o.f0 || 440, t0 + duration);
    const gain = c.createGain();
    this.envelope(gain, t0, o.a || .004, duration, o.pk || .3);
    osc.connect(gain);
    this.output(gain, o.wet ?? .3);
    this.track(osc);
    osc.start(t0);
    osc.stop(t0 + Math.max(o.a || .004, .006) + duration + .05);
  }

  /** Głos: piłokształtny ton z wibratem przepuszczony przez formanty. */
  private voice(t0: number, duration: number, f0: number, f1: number, peak: number, formants: number[], vibrato = 18) {
    const c = this.ctx!, osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(f1, t0 + duration);
    const lfo = c.createOscillator(), lfoDepth = c.createGain();
    lfo.frequency.value = this.random(5, 8);
    lfoDepth.gain.value = vibrato;
    lfo.connect(lfoDepth);
    lfoDepth.connect(osc.frequency);
    const gain = c.createGain();
    this.envelope(gain, t0, .03, duration, peak);
    for (const frequency of formants) {
      const band = c.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = frequency;
      band.Q.value = 6;
      osc.connect(band);
      band.connect(gain);
    }
    this.output(gain, .45);
    this.track(osc);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + duration + .1);
    lfo.stop(t0 + duration + .1);
  }
}
