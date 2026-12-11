// Generowany dźwięk gry.
// Przeciw trzaskom: (1) dźwięki planujemy z wyprzedzeniem LOOKAHEAD, bo na Androidzie wątek audio
// bywa już za currentTime i narastanie głośności przeskakiwało od zera do szczytu (klik);
// (2) miks ma zapas głośności, kompresor i limiter; (3) limit jednoczesnych głosów
// i dławienie powtarzających się dźwięków (kroki, uderzenia szczątków).
const LOOKAHEAD = .035;
const MAX_VOICES = 40;
export function createAudio(rnd) {
const S={ctx:null,on:true};
S.level=.62;S.active=0;
S.init=()=>{if(S.ctx){if(S.ctx.state!=='running')S.ctx.resume?.();return;}const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
  try{let c;try{c=new C({latencyHint:'balanced'});}catch{c=new C();}S.ctx=c;
  // Limiter na końcu toru: wspólny dla efektów i lektora.
  const limiter=c.createDynamicsCompressor();limiter.threshold.value=-3;limiter.knee.value=0;limiter.ratio.value=20;limiter.attack.value=.001;limiter.release.value=.12;limiter.connect(c.destination);S.limiter=limiter;
  const comp=c.createDynamicsCompressor();comp.threshold.value=-16;comp.knee.value=8;comp.ratio.value=5;comp.attack.value=.004;comp.release.value=.25;comp.connect(limiter);
  S.master=c.createGain();S.master.gain.value=S.on?S.level:0;S.master.connect(comp);
  const len=c.sampleRate*1.6|0,ir=c.createBuffer(1,len,c.sampleRate);{const d=ir.getChannelData(0);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,3);}
  const cv=c.createConvolver();cv.buffer=ir;S.rev=c.createGain();S.rev.gain.value=.45;S.rev.connect(cv);cv.connect(S.master);
  const nb=c.createBuffer(1,c.sampleRate*2,c.sampleRate),nd=nb.getChannelData(0);for(let i=0;i<nd.length;i++)nd[i]=Math.random()*2-1;S.noiseB=nb;
  // ambient: niski dron lochu
  const lp=c.createBiquadFilter();lp.type='lowpass';lp.frequency.value=170;const dg=c.createGain();dg.gain.value=.05;lp.connect(dg);dg.connect(S.master);
  for(const f of[55,55.35,82.6]){const o=c.createOscillator();o.type='sawtooth';o.frequency.value=f;o.connect(lp);o.start();}
  const lfo=c.createOscillator(),lg=c.createGain();lfo.frequency.value=.07;lg.gain.value=70;lfo.connect(lg);lg.connect(lp.frequency);lfo.start();
  }catch(e){S.ctx=null;}};
const T=()=>S.ctx.currentTime+LOOKAHEAD;
const track=src=>{S.active++;src.onended=()=>{S.active--;};};
const last={};
/** Dławienie: ten sam rodzaj dźwięku najwyżej raz na `ms` milisekund. */
const throttle=(key,ms)=>{const now=performance.now();if(now-(last[key]||0)<ms)return true;last[key]=now;return false;};
function out(node,wet){node.connect(S.master);if(wet){const g=S.ctx.createGain();g.gain.value=wet;node.connect(g);g.connect(S.rev);}}
function env(g,t0,a,d,pk){a=Math.max(a,.006);g.gain.value=0;g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(pk,t0+a);g.gain.exponentialRampToValueAtTime(.0001,t0+a+d);}
function noise(t0,dur,o={}){const c=S.ctx,s=c.createBufferSource();s.buffer=S.noiseB;s.loop=true;const f=c.createBiquadFilter();f.type=o.type||'bandpass';f.Q.value=o.Q||1;
  f.frequency.setValueAtTime(o.f0||1000,t0);f.frequency.exponentialRampToValueAtTime(o.f1||o.f0||1000,t0+dur);const g=c.createGain();env(g,t0,o.a||.004,dur,o.pk||.4);
  s.connect(f);f.connect(g);out(g,o.wet??.3);track(s);s.start(t0,rnd(1.5));s.stop(t0+Math.max(o.a||.004,.006)+dur+.05);}
function tone(t0,dur,o={}){const c=S.ctx,s=c.createOscillator();s.type=o.type||'sine';s.frequency.setValueAtTime(o.f0||440,t0);s.frequency.exponentialRampToValueAtTime(o.f1||o.f0||440,t0+dur);
  const g=c.createGain();env(g,t0,o.a||.004,dur,o.pk||.3);s.connect(g);out(g,o.wet??.3);track(s);s.start(t0);s.stop(t0+Math.max(o.a||.004,.006)+dur+.05);}
function voice(t0,dur,f0,f1,pk,forms,vib=18){const c=S.ctx,o=c.createOscillator();o.type='sawtooth';o.frequency.setValueAtTime(f0,t0);o.frequency.exponentialRampToValueAtTime(f1,t0+dur);
  const l=c.createOscillator(),lg=c.createGain();l.frequency.value=rnd(5,8);lg.gain.value=vib;l.connect(lg);lg.connect(o.frequency);
  const g=c.createGain();env(g,t0,.03,dur,pk);for(const fq of forms){const bp=c.createBiquadFilter();bp.type='bandpass';bp.frequency.value=fq;bp.Q.value=6;o.connect(bp);bp.connect(g);}
  out(g,.45);track(o);o.start(t0);l.start(t0);o.stop(t0+dur+.1);l.stop(t0+dur+.1);}
const can=()=>S.on&&S.ctx&&S.active<MAX_VOICES;
Object.assign(S,{
  step(){if(!can()||throttle('step',70))return;const t=T();noise(t,.05,{f0:500,f1:200,pk:.12,wet:.2});tone(t,.06,{f0:95,f1:60,pk:.1,wet:0});},
  select(){if(!can())return;const t=T();tone(t,.12,{type:'triangle',f0:520,pk:.08});tone(t+.05,.15,{type:'triangle',f0:780,pk:.06});},
  whoosh(k=1){if(!can())return;const t=T();noise(t,.18/k,{f0:280,f1:2600,Q:1.4,pk:.45,a:.09/k,wet:.15});},
  clang(){if(!can())return;const t=T();for(const f of[620,1410,2230,3170,4400])tone(t,rnd(.6,1.1),{f0:f*rnd(.97,1.03),pk:.1,wet:.5});noise(t,.04,{type:'highpass',f0:4000,pk:.5});},
  slice(){if(!can())return;const t=T();noise(t,.13,{type:'highpass',f0:2500,f1:7000,pk:.45,wet:.2});tone(t,.1,{type:'sawtooth',f0:900,f1:180,pk:.08});},
  splat(big=1){if(!can())return;const t=T();noise(t,.35*big,{type:'lowpass',f0:1100,f1:160,pk:.85,a:.002,wet:.25});for(let i=0;i<5;i++)noise(t+rnd(.05,.4)*big,.06,{type:'lowpass',f0:rnd(400,900),pk:.3,wet:.3});},
  crunch(){if(!can())return;const t=T();for(let i=0;i<12;i++)noise(t+i*rnd(.015,.035),.03,{f0:rnd(1000,2800),Q:3,pk:.55,wet:.15});S.thud(1);},
  thud(v=1){if(!can()||(v<.5&&throttle('thud',60)))return;const t=T();tone(t,.35,{f0:140,f1:38,pk:.7*v,wet:.2});noise(t,.14,{type:'lowpass',f0:320,pk:.45*v,wet:.2});},
  boom(){if(!can())return;const t=T();tone(t,1.3,{f0:85,f1:24,pk:1,wet:.6});noise(t,1,{type:'lowpass',f0:500,f1:50,pk:.8,wet:.6});},
  grunt(w){if(!can())return;const b=w?150:105;voice(T(),.24,b,b*.7,.4,[600,1050],6);},
  scream(w,long){if(!can())return;const t=T(),b=w?560:410,d=long?1.6:.9;voice(t,d,b,b*.5,.32,[800,1250,2600]);noise(t,d,{f0:1600,Q:2,pk:.06,wet:.4});},
  rise(w){if(!can())return;const t=T(),b=w?330:250;voice(t,1.5,b,b*2.4,.3,[800,1300,2700],30);},
  magic(){if(!can())return;const t=T();for(let i=0;i<6;i++)tone(t+i*.12,.9,{type:'triangle',f0:300*(i+1)*.7,f1:300*(i+1)*1.4,pk:.06,wet:.8});noise(t,1.2,{type:'highpass',f0:800,f1:6000,pk:.12,a:.4,wet:.6});},
  gong(){if(!can())return;const t=T();for(const f of[98,196.5,293,415,587])tone(t,2.6,{f0:f,pk:.16,wet:.8});},
});
// Ściszenie efektów, gdy mówi lektor — żeby słowa nie ginęły pod krzykami.
S.duck=on=>{if(!S.ctx||!S.master)return;const t=S.ctx.currentTime;S.master.gain.cancelScheduledValues(t);S.master.gain.setTargetAtTime(S.on?(on?S.level*.4:S.level):0,t,.08);};
// Płynna zmiana głośności (bez skoku wartości, który daje klik).
S.setOn=on=>{S.on=on;if(!S.ctx||!S.master)return;const t=S.ctx.currentTime;S.master.gain.cancelScheduledValues(t);S.master.gain.setTargetAtTime(on?S.level:0,t,.05);};

  return { S };
}
