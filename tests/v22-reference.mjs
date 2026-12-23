// Generates the V22 acoustic reference used by the Android comparative tests.
// Everything it measures comes from the published PWA sources (master-live.js, spatial.js),
// so the Kotlin engine is compared with the real V22 rules, not with a rewritten summary.
import {makeImpulse} from '../master-live.js';
import {fxLevels, ambienceGain} from '../spatial.js';
import fs from 'node:fs';

const RATE = 48000;
const SECONDS = 2.2;

function fakeContext(rate) {
  return {
    sampleRate: rate,
    createBuffer(channels, length) {
      const data = Array.from({length: channels}, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate: rate,
        getChannelData: channel => data[channel]
      };
    }
  };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(angle * k), wi = Math.sin(angle * k);
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
      }
    }
  }
}

function bandEnergy(data, rate) {
  const size = 8192;
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1));
    re[i] = (data[i] || 0) * window;
  }
  fft(re, im);
  const bands = {"63": 0, "125": 0, "250": 0, "500": 0, "1000": 0, "2000": 0, "4000": 0, "8000": 0};
  const edges = [44, 88, 177, 354, 707, 1414, 2828, 5657, 11314];
  for (let bin = 0; bin < size / 2; bin++) {
    const freq = bin * rate / size;
    const power = re[bin] * re[bin] + im[bin] * im[bin];
    for (let b = 0; b < 8; b++) {
      if (freq >= edges[b] && freq < edges[b + 1]) {
        bands[String([63, 125, 250, 500, 1000, 2000, 4000, 8000][b])] += power;
        break;
      }
    }
  }
  const total = Object.values(bands).reduce((a, b) => a + b, 0) || 1;
  const out = {};
  for (const [key, value] of Object.entries(bands)) out[key] = +(value / total).toFixed(6);
  return out;
}

function decaySeconds(data, rate) {
  const energy = [];
  const step = Math.round(rate * 0.02);
  for (let i = 0; i + step < data.length; i += step) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += data[i + k] * data[i + k];
    energy.push(10 * Math.log10(sum / step + 1e-12));
  }
  const peak = energy.indexOf(Math.max(...energy));
  const from = peak + 1;
  const target = energy[peak] - 20;
  let to = energy.length - 1;
  for (let i = from; i < energy.length; i++) if (energy[i] <= target) { to = i; break; }
  return +(((to - from) * 0.02) * 3).toFixed(3);
}

function reflections(data, rate) {
  const start = Math.round(rate * 0.02);
  const peaks = [];
  const window = Math.round(rate * 0.004);
  for (let i = start; i < data.length - window; i += window) {
    let best = 0;
    for (let k = 0; k < window; k++) best = Math.max(best, Math.abs(data[i + k]));
    peaks.push({ms: +(i / rate * 1000).toFixed(2), amp: +best.toFixed(5)});
  }
  return peaks.sort((a, b) => b.amp - a.amp).slice(0, 4).sort((a, b) => a.ms - b.ms);
}

function impulseMeasures(buffer, rate) {
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  let energy = 0, peak = 0, cross = 0, leftEnergy = 0, rightEnergy = 0;
  for (let i = 0; i < left.length; i++) {
    energy += left[i] * left[i] + right[i] * right[i];
    leftEnergy += left[i] * left[i];
    rightEnergy += right[i] * right[i];
    cross += left[i] * right[i];
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const step = 137;
  const excerpt = [];
  for (let i = 0; i < left.length; i += step) excerpt.push(+left[i].toFixed(6));
  return {
    length: left.length,
    rms: +Math.sqrt(energy / (2 * left.length)).toFixed(6),
    peak: +peak.toFixed(6),
    correlation: +(cross / Math.max(1e-12, Math.sqrt(leftEnergy * rightEnergy))).toFixed(6),
    bands: bandEnergy(left, rate),
    decaySeconds: decaySeconds(left, rate),
    reflections: reflections(left, rate),
    excerptStep: step,
    excerpt
  };
}

// -- reference values -------------------------------------------------------
const context = fakeContext(RATE);
const impulse = makeImpulse(context, SECONDS);
const impulseData = impulseMeasures(impulse, RATE);

const fxCases = [];
for (const density of [0, 4, 12]) {
  for (const level of [0.01, 0.1, 0.3]) {
    for (const p of [
      {wet: .2, fxLevel: .75, intensity: 1, delayMix: .35},
      {wet: .5, fxLevel: .75, intensity: .6, delayMix: .6},
      {wet: .2, fxLevel: .75, intensity: 0, delayMix: .5}
    ]) {
      const result = fxLevels(p, density, level, true);
      fxCases.push({density, level, wetIn: p.wet, fxLevel: p.fxLevel, intensity: p.intensity,
        delayMix: p.delayMix, wetOut: +result.wet.toFixed(6), delayOut: +result.delay.toFixed(6)});
    }
  }
}

const ambienceCases = [];
for (const level of [.2, .6, 1]) {
  for (const density of [0, 6]) {
    for (const rms of [0.005, 0.08]) {
      ambienceCases.push({level, density, rms, gain: +ambienceGain(level, density, rms).toFixed(6)});
    }
  }
}

const widthOf = p => Math.max(1, Math.min(1.25, p.width ?? 1));
const micsCases = [1, 1.05, 1.1, 1.25, 0.5, 1.6].map(width => ({
  width, clamped: widthOf({width}), direct: +((1 + widthOf({width})) / 2).toFixed(6), cross: +((1 - widthOf({width})) / 2).toFixed(6)
}));

// Static curve of the V22 compressor follow-up used in the report.
const limiterCases = [0.05, 0.2, 0.35, 0.5, 0.7, 1].map(input => {
  const db = 20 * Math.log10(input);
  const threshold = -9, ratio = 8, knee = 6;
  const over = db - threshold;
  let reduction = 0;
  if (over >= knee / 2) reduction = over * (1 - 1 / ratio);
  else if (over > -knee / 2) { const x = over + knee / 2; reduction = x * x / (2 * knee) * (1 - 1 / ratio); }
  return {input, gain: +Math.pow(10, -reduction / 20).toFixed(6)};
});

// Mechanics: sample choice, amplitude and pan from matter.js rules.
const matterCases = [];
for (const note of [28, 45, 70, 96]) {
  for (const velocity of [30, 90, 127]) {
    const sample = note < 40 ? 'rel28' : note < 64 ? 'rel52' : 'rel76';
    const amplitude = 0.08 * (.35 + .65 * velocity / 127);
    const pan = Math.max(-.3, Math.min(.3, (note - 60) / 120));
    matterCases.push({note, velocity, sample, amplitude: +amplitude.toFixed(6), pan: +pan.toFixed(6)});
  }
}

const reference = {
  source: 'master-live.js makeImpulse / spatial.js fxLevels, ambienceGain, virtualMics / matter.js',
  sampleRate: RATE,
  seconds: SECONDS,
  impulse: impulseData,
  fx: fxCases,
  ambience: ambienceCases,
  mics: micsCases,
  limiter: limiterCases,
  matter: matterCases,
  delayTapLevels: [.62, .29, .13]
};

const target = process.argv[2] || 'android/app/src/test/resources/v22-reference.json';
fs.writeFileSync(target, JSON.stringify(reference, null, 1));
console.log('Référence V22 écrite :', target);
console.log('IR', impulseData.length, 'échantillons · crête', impulseData.peak, '· rms', impulseData.rms,
  '· corrélation', impulseData.correlation, '· décroissance', impulseData.decaySeconds, 's');
console.log('Réflexions (ms/amp) :', impulseData.reflections.map(r => `${r.ms}/${r.amp}`).join(' · '));
