// Wet-only space and virtual microphones. The direct piano signal is never routed through this graph.
export const BOUNDS = [65, 131, 262, 523, 1047];
export const AZIMUTHS = {'180': [-80, -48, -16, 16, 48, 80], '360': [-150, -90, -30, 30, 90, 150]};

const filter = (c, type, frequency) => {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = .707;
  return f;
};

export function register(note) {
  const hz = 440 * 2 ** ((note - 69) / 12);
  return BOUNDS.filter(f => hz >= f).length;
}

export function position(deg) {
  const a = deg * Math.PI / 180;
  return {x: Math.sin(a), z: -Math.cos(a)};
}

export function hrtf(c, deg) {
  const p = c.createPanner();
  p.panningModel = 'HRTF';
  if (p.panningModel !== 'HRTF') throw Error('Binaural HRTF indisponible sur ce navigateur.');
  p.distanceModel = 'inverse';
  p.rolloffFactor = 0;
  const {x, z} = position(deg);
  p.positionX.value = x;
  p.positionY.value = 0;
  p.positionZ.value = z;
  return p;
}

export function azimuths(mode, spread = 50) {
  const base = AZIMUTHS[mode];
  if (!base) throw Error('Orizon invalide.');
  const k = .55 + .75 * Math.max(0, Math.min(1, spread / 100));
  return base.map(a => Math.max(-170, Math.min(170, a * k)));
}

// Mid/side width plus a short Haas delay on the side component only: no comb filtering on the centre.
export function virtualMics(c, params = {}) {
  const width = Math.max(0, Math.min(2, params.width ?? 1));
  const space = Math.max(0, Math.min(1, (params.spread ?? 50) / 100));
  const input = c.createGain(), output = c.createGain();
  const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
  const midL = c.createGain(), midR = c.createGain(), sideL = c.createGain(), sideR = c.createGain();
  const side = c.createGain(), delay = c.createDelay(.05), sideW = c.createGain(), sideInv = c.createGain();
  const outL = c.createGain(), outR = c.createGain();
  midL.gain.value = midR.gain.value = .5;
  sideL.gain.value = .5; sideR.gain.value = -.5;
  sideW.gain.value = sideInv.gain.value = width;
  delay.delayTime.value = .0002 + .0009 * space;
  input.connect(split);
  split.connect(midL, 0); split.connect(midR, 1); split.connect(sideL, 0); split.connect(sideR, 1);
  midL.connect(side).connect(delay).connect(sideW);
  midR.connect(side);
  midL.connect(outL); midR.connect(outL); sideW.connect(outL);
  midL.connect(outR); midR.connect(outR); sideW.connect(sideInv).connect(outR);
  outL.connect(merge, 0, 0); outR.connect(merge, 0, 1); merge.connect(output);
  return {
    input, output,
    update(p) {
      sideW.gain.value = sideInv.gain.value = Math.max(0, Math.min(2, p.width ?? width));
      delay.delayTime.value = .0002 + .0009 * Math.max(0, Math.min(1, (p.spread ?? 50) / 100));
    }
  };
}

// Two independent mono reflections. The source is never connected straight to the target.
export function wetSpace(c, verb, target, mode) {
  if (mode === 'natural') { verb.connect(target); return; }
  if (!AZIMUTHS[mode]) throw Error('Orizon invalide.');
  const split = c.createChannelSplitter(2), angle = mode === '360' ? 135 : 65;
  const left = hrtf(c, -angle), right = hrtf(c, angle);
  const a = c.createGain(), b = c.createGain();
  a.gain.value = b.gain.value = .707;
  verb.connect(split); split.connect(left, 0); split.connect(right, 1);
  left.connect(a).connect(target); right.connect(b).connect(target);
}

// Register guidance in 250 ms windows, no gating of the piano.
export function guide(events, seconds, offset = 0) {
  const steps = Math.ceil(seconds * 4) + 1;
  const bins = Array.from({length: 6}, () => new Float32Array(steps));
  for (const e of events) {
    const d = e.d;
    if (!d || (d[0] & 240) !== 144 || !d[2]) continue;
    const i = Math.floor((e.t / 1000 + offset) * 4);
    if (i < 0 || i >= steps) continue;
    bins[register(d[1])][i] += d[2] / 127;
  }
  for (const b of bins) {
    let prev = 0;
    for (let i = 0; i < steps; i++) {
      prev = Math.max(Math.min(1, b[i] / 2), prev * .82);
      b[i] = .76 + .24 * prev;
    }
  }
  return bins;
}

export function adaptiveWet(amount, density, level = 0, live = false) {
  const a = Math.max(0, Math.min(1, Number(amount) || 0));
  return a * (live ? .26 : 1) / (1 + Math.max(0, density) * .045 + Math.max(0, level) * 3);
}

// Offline binaural render. The captured piano gets the full treatment, wet stays wet-only.
export async function renderOrizon(buffer, events, {space = '360', params, offset = 0, impulse, matter = null} = {}) {
  if (!buffer?.length) throw Error('Capture audio du piano nécessaire.');
  if (!AZIMUTHS[space]) throw Error('Choisir Horizon 180° ou Sphère 360°.');
  const p = params;
  const sr = buffer.sampleRate, tail = p.seconds + .25;
  const c = new OfflineAudioContext(2, buffer.length + Math.ceil(sr * tail), sr);
  const source = c.createBufferSource();
  source.buffer = buffer;
  const mix = c.createGain(), dry = c.createGain();
  const dryCut = filter(c, 'lowpass', p.cutoff);
  const bass = filter(c, 'lowshelf', 180), eq = filter(c, 'peaking', 260), air = filter(c, 'highshelf', 3500);
  bass.gain.value = p.lowShelf;
  eq.gain.value = p.presence; eq.Q.value = .8;
  air.gain.value = p.air;
  source.connect(dry).connect(dryCut).connect(bass).connect(eq).connect(air).connect(mix);
  const verb = c.createConvolver();
  verb.buffer = impulse(c, p.seconds);
  const mics = virtualMics(c, p);
  const wet = c.createGain();
  wet.gain.value = p.wet;
  source.connect(filter(c, 'highpass', 100)).connect(filter(c, 'lowpass', p.wetCut)).connect(verb);
  wetSpace(c, verb, mics.input, space);
  mics.output.connect(wet).connect(mix);
  const envelopes = guide(events, buffer.duration, offset), azimuthList = azimuths(space, p.spread);
  const mono = c.createGain();
  mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.channelInterpretation = 'speakers';
  const monoCut = filter(c, 'lowpass', p.wetCut);
  source.connect(mono).connect(monoCut);
  const scale = 1.22 * p.wet;
  for (let i = 0; i < 6; i++) {
    let band = monoCut;
    if (i > 0) { const hp = filter(c, 'highpass', BOUNDS[i - 1]); band.connect(hp); band = hp; }
    if (i < 5) { const lp = filter(c, 'lowpass', BOUNDS[i]); band.connect(lp); band = lp; }
    const g = c.createGain();
    g.gain.value = scale * envelopes[i][0];
    for (let k = 1; k < envelopes[i].length; k++) g.gain.setTargetAtTime(scale * envelopes[i][k], k * .25, .14);
    band.connect(g).connect(hrtf(c, azimuthList[i])).connect(mix);
  }
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = p.limiter; comp.knee.value = 18; comp.ratio.value = 2.2; comp.attack.value = .025; comp.release.value = .25;
  mix.connect(comp).connect(c.destination);
  if (matter) await matter(c, mix, events, p, offset);
  source.start();
  return c.startRendering();
}
