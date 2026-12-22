// Original pre-rendered synthetic piano samples. Demo only; no MIDI or USB access.
import {wetSpace, virtualMics, fxLevels, ambienceGain, delayTaps, vinylGrain, vinylTick, vinylTimes} from './spatial.js';
export const ANCHORS = [24, 36, 48, 60, 72, 84, 96, 108];

export function sampleFor(note) {
  return ANCHORS.reduce((best, n) => Math.abs(n - note) < Math.abs(best - note) ? n : best, ANCHORS[0]);
}

export function planVoices(notes, felt = 0) {
  if (notes.length > 2500) throw Error('Démo trop dense : réduire les effets MIDI.');
  const softness = 1 - .25 * Math.max(0, Math.min(1, felt / 100));
  return notes.filter(n => Number.isFinite(n.t) && Number.isFinite(n.end) && n.n >= 0 && n.n <= 127 && n.v > 0).map(n => ({
    ...n, anchor: sampleFor(n.n), rate: 2 ** ((n.n - sampleFor(n.n)) / 12),
    level: .14 * (Math.min(127, n.v) / 127) ** 1.55 * softness,
    start: Math.max(0, n.t / 1000), release: Math.max(n.t / 1000 + .015, n.end / 1000)
  }));
}

let bank;
async function loadBank(c) {
  if (!bank) bank = Promise.all(ANCHORS.map(async n => {
    const r = await fetch(new URL('./demo-samples/' + n + '.ogg', import.meta.url));
    if (!r.ok) throw Error('Échantillon de démo indisponible : ' + n);
    return [n, await c.decodeAudioData(await r.arrayBuffer())];
  })).then(p => new Map(p)).catch(e => { bank = null; throw e; });
  return bank;
}

export async function renderDemo(notes, events, params = {}) {
  const voices = planVoices(notes, params.macros?.felt * 100);
  if (!voices.length) throw Error('La démo ne contient aucune note.');
  const seconds = Math.max(...voices.map(n => n.release)) + 1.1;
  if (seconds > 45) throw Error('Démo limitée à 45 secondes.');
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  const samples = await loadBank(c);
  const bus = [c.createGain(), c.createGain()];
  bus[0].gain.value = 1;
  bus[1].gain.value = .72;
  for (const b of bus) b.connect(c.destination);
  for (const e of events) {
    const d = e.d;
    if (d[0] === 177 && d[1] === 11) bus[1].gain.setTargetAtTime(.72 * d[2] / 127, Math.max(0, e.t / 1000), .035);
  }
  for (const n of voices) {
    const source = c.createBufferSource(), gain = c.createGain(), filter = c.createBiquadFilter(), pan = c.createStereoPanner();
    source.buffer = samples.get(n.anchor);
    source.playbackRate.value = n.rate;
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(11000, 1500 + 70 * n.v + Math.max(0, n.n - 60) * 90);
    filter.Q.value = .15;
    pan.pan.value = Math.max(-.68, Math.min(.68, (n.n - 64) / 64));
    const naturalEnd = n.start + source.buffer.duration / n.rate, end = Math.min(n.release + .65, naturalEnd);
    gain.gain.setValueAtTime(0, n.start);
    gain.gain.linearRampToValueAtTime(n.level, n.start + .006);
    if (n.release < naturalEnd) {
      gain.gain.setValueAtTime(n.level, n.release);
      gain.gain.exponentialRampToValueAtTime(.0001, Math.max(n.release + .001, end));
    }
    source.connect(filter).connect(gain).connect(pan).connect(bus[n.ch === 1 ? 1 : 0]);
    source.start(n.start);
    source.stop(Math.max(n.start + .007, end));
  }
  return c.startRendering();
}

// Same principle as the live path: dry anchor, independently modulated wet-only bus.
export async function demoAcoustics(buffer, events, {space = 'natural', params, impulse, offset = 0, matter = null, ambience = null, ambienceLevel = 0} = {}) {
  const p = params;
  const c = new OfflineAudioContext(2, buffer.length + Math.ceil(buffer.sampleRate * (Math.max(p.seconds+.25,p.delayMix>0?p.delayTime*3+.4:0))), buffer.sampleRate);
  const s = c.createBufferSource();
  s.buffer = buffer;
  const mix = c.createGain(), dry = c.createGain();
  const bass = c.createBiquadFilter(), eq = c.createBiquadFilter(), air = c.createBiquadFilter();
  const dryCut = c.createBiquadFilter(),attackEQ=c.createBiquadFilter();
  attackEQ.type='peaking';attackEQ.frequency.value=2900;attackEQ.Q.value=.85;attackEQ.gain.value=-3*(p.feltShape||0);
  dryCut.type = 'lowpass'; dryCut.frequency.value = p.cutoff; dryCut.Q.value = .707;
  bass.type = 'lowshelf'; bass.frequency.value = 180; bass.gain.value = p.lowShelf;
  eq.type = 'peaking'; eq.frequency.value = 260; eq.Q.value = .8; eq.gain.value = p.presence;
  air.type = 'highshelf'; air.frequency.value = 3500; air.gain.value = p.air;
  s.connect(dry).connect(dryCut).connect(bass).connect(eq).connect(attackEQ).connect(air).connect(mix);
  const hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), verb = c.createConvolver();
  const mics = virtualMics(c, p), wet = c.createGain();
  hp.type = 'highpass'; hp.frequency.value = 100;
  lp.type = 'lowpass'; lp.frequency.value = p.wetCut;
  verb.normalize=false;
  verb.buffer = impulse(c, p.seconds);
  s.connect(hp).connect(lp).connect(verb);
  wetSpace(c, verb, mics.input, space);
  mics.output.connect(wet).connect(mix);
  const times = events.filter(e => (e.d[0] & 240) === 144 && e.d[2] > 0).map(e => e.t / 1000 + offset).sort((a, b) => a - b);
  let ambientGain=null;
  if(ambience&&ambienceLevel>0){
    const src=c.createBufferSource(),hp=c.createBiquadFilter();ambientGain=c.createGain();
    src.buffer=ambience;src.loop=true;hp.type='highpass';hp.frequency.value=85;
    ambientGain.gain.value=0;src.connect(hp).connect(ambientGain).connect(mix);src.start();
  }
  let left = 0, right = 0;
  wet.gain.value = fxLevels(p).wet;
  for (let t = 0; t < buffer.duration; t += .2) {
    while (right < times.length && times[right] <= t) right++;
    while (left < right && times[left] < t - 1.8) left++;
    const density = right - left;
    wet.gain.setTargetAtTime(fxLevels(p,density).wet, t, .25);
    ambientGain?.gain.setTargetAtTime(ambienceGain(ambienceLevel*p.intensity,density),t,.25);
    lp.frequency.setTargetAtTime(p.wetCut - Math.min(p.wetCut * .35, density * 110), t, .3);
  }
  if(ambientGain){ambientGain.gain.setTargetAtTime(0,buffer.duration,.18);}
  if(p.delayMix>0){const gain=c.createGain();gain.gain.value=fxLevels(p).delay;delayTaps(c,s,gain,p.delayTime);gain.connect(mix);}
  if(p.vinyl>0){const grain=vinylGrain(c),g=c.createGain();g.gain.value=1;g.connect(mix);
    for(const t of vinylTimes(buffer.duration)){const density=times.filter(n=>n<=t&&n>t-1.8).length;vinylTick(c,grain,g,t,p.vinyl*p.intensity/(1+density*.12));}}
  mix.connect(c.destination);
  if (matter) await matter(c, mix, events, p, offset);
  s.start();
  return c.startRendering();
}

