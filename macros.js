// Six macros -> one coherent acoustic state. Audio only: no voice change, no extra instrument.
export const MACROS = [
  {id: 'felt', name: 'Feutre', hint: 'Attaque douce, fibre, aigus adoucis'},
  {id: 'warmth', name: 'Chaleur', hint: 'Basses rondes, harmoniques riches'},
  {id: 'mechanics', name: 'Mécaniques', hint: 'Marteaux, relâchements, pédales'},
  {id: 'resonance', name: 'Résonance', hint: 'Vibrations prolongées'},
  {id: 'space', name: 'Espace', hint: 'Micros virtuels, largeur, profondeur'},
  {id: 'intensity', name: 'Intensité', hint: 'Original / augmentation acoustique'}
];
export const DEFAULT_MACROS = {felt: 20, warmth: 50, mechanics: 25, resonance: 40, space: 50, intensity: 100};
export const NEUTRAL_MACROS = {felt: 0, warmth: 0, mechanics: 0, resonance: 0, space: 0, intensity: 100};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const unit = v => {
  const x = Number(v);
  return Number.isFinite(x) ? clamp(x / 100, 0, 1) : 0;
};

export function normalizeMacros(values = {}) {
  const out = {};
  for (const {id} of MACROS) out[id] = values[id] == null ? DEFAULT_MACROS[id] / 100 : unit(values[id]);
  return out;
}

// Every macro moves several parameters at once so the difference is audible, not cosmetic.
export function acousticParams(values = {}) {
  const v = normalizeMacros(values), {felt: f, warmth: w, mechanics: m, resonance: r, space: s, intensity: i} = v;
  const cutoff = clamp(11500 * (1 - .62 * f) * (1 + .12 * w), 1800, 12000);
  const damping = clamp(6800 - 3600 * f + 1300 * w, 1800, 9000);
  return {
    macros: v,
    intensity: i,
    cutoff,
    wetCut: Math.min(cutoff, damping),
    lowShelf: 1.2 + 5.4 * w + 1.2 * r,
    presence: 1.8 * w - 2.6 * f,
    air: 1.2 * w - 8.5 * f,
    wet: (0.10 + 0.30 * r + 0.10 * s) * i,
    seconds: 1.1 + 2.0 * r + 0.4 * s,
    room: 0.45 + 0.55 * r,
    width: 1 + 0.55 * s,
    spread: 16 + 44 * s,
    matter: {attack: .55 * m + .30 * f, release: .60 * m, pedal: .50 * m},
    texture: .5 * m,
    limiter: -18 - 2 * i,
    reverbCC: Math.round(127 * Math.min(1, .12 + .88 * r)),
    chorusCC: Math.round(127 * Math.min(1, .85 * s)),
    preset: f > .55 ? 'warm' : f < .15 && w > .4 ? 'clear' : 'natural'
  };
}

// Live MIDI output stays within controller messages: the physical voice is never selected or changed.
export function midiCc(params, previous = null) {
  const wanted = [[91, params.reverbCC], [93, params.chorusCC]];
  return wanted.filter(([cc, value]) => !previous || previous[cc] !== value).map(([cc, value]) => [177, cc, clamp(Math.round(value), 0, 127)]);
}
export const MIDI_CC_RESET = [[177, 91, 0], [177, 93, 0]];

export function orbVisual(params, energy = 0, time = 0) {
  const e = clamp(Number(energy) || 0, 0, 1), m = params.macros;
  return {
    hue: 60 - 26 * m.warmth,
    sat: 26 + 36 * m.space,
    light: 42 + 16 * m.intensity - 8 * m.felt,
    scale: .70 + .20 * m.intensity + .10 * e,
    blur: 6 + 26 * m.felt,
    rings: 1 + Math.round(5 * m.space),
    ringSpread: .18 + .55 * m.space,
    ticks: Math.round(24 * m.mechanics),
    energy: e,
    macros: m,
    breathe: Math.sin(time * Math.PI * .5) * .5 + .5
  };
}

// Playback envelope for the orb, cheap enough for a phone.
export function envelope(events, end, step = .05) {
  const n = Math.max(1, Math.ceil(Math.max(0, end) / 1000 / step) + 1), out = new Float32Array(n);
  for (const e of events) {
    const d = e.d;
    if (!d || (d[0] & 240) !== 144 || !d[2]) continue;
    const i = Math.floor(Math.max(0, e.t) / 1000 / step);
    if (i >= n) continue;
    out[i] = Math.min(1, out[i] + d[2] / 127);
  }
  for (let i = 1; i < n; i++) out[i] = Math.max(out[i], out[i - 1] * .86);
  return out;
}

// Old saved sessions carried a morphose index; keep their recordings usable.
export function legacyMacros(settings = {}) {
  const presets = [
    [0, 0, 0, 0, 0],
    [70, 40, 60, 30, 25],
    [15, 75, 30, 80, 80],
    [55, 70, 25, 60, 35],
    [5, 35, 20, 55, 70],
    [60, 45, 85, 50, 45],
    [45, 50, 95, 60, 40],
    [10, 60, 35, 95, 95]
  ];
  const p = presets[clamp(Number(settings.morphId) || 0, 0, 7)];
  return {felt: p[0], warmth: p[1], mechanics: p[2], resonance: p[3], space: p[4], intensity: 100};
}
