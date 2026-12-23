// Native Lutherie Engine — MIDI only.
// The CLP-825 makes the sound; this module shapes the playing. No voice selection,
// no SysEx, no audio. Two rules come from the instrument itself: the expressive stream
// (key acceleration, high-resolution velocity, polyphonic aftertouch) is carried through
// untouched and in order, and no controller is sent on assumption.
export const KEY_LOW = 21;
export const KEY_HIGH = 108;
export const SUSTAIN = 64;
export const SOSTENUTO = 66;
export const SOFT = 67;
export const PEDAL_CCS = Object.freeze([SUSTAIN, SOSTENUTO, SOFT]);
export const BRIGHTNESS = 74;
export const KEY_ACCELERATION = 19;
export const VELOCITY_PREFIX = 88;
// Sculpting controllers documented for the CLP-825: they pass through, they are never
// invented, and their acoustic effect is still unmeasured.
export const SCULPT_CCS = Object.freeze([7, 10, 11, 71, 72, 73, BRIGHTNESS, 91, 93]);
export const PASS_CCS = Object.freeze([...PEDAL_CCS, ...SCULPT_CCS, KEY_ACCELERATION, VELOCITY_PREFIX]);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
// Macros arrive both as 0..1 and as 0..100 depending on the caller: accept either.
const fraction = (v, fallback = 0) => {
  const x = num(v, fallback);
  return clamp(x > 1 ? x / 100 : x, 0, 1);
};

export function inKeyboard(note) {
  return Number.isInteger(note) && note >= KEY_LOW && note <= KEY_HIGH;
}

/** 0 at the lowest key, 1 at the highest: continuous, so no register ever steps. */
export function registerOf(note) {
  return clamp((num(note, 60) - KEY_LOW) / (KEY_HIGH - KEY_LOW), 0, 1);
}

// One morphose only: the felted O•° reference. Position 0 leaves the piano untouched,
// 1 is the reference, and everything in between is a straight interpolation, so the
// macro never jumps and behaves the same on all 88 keys.
export const MORPHOSE = Object.freeze({felt: .72, touch: .52, body: .35, air: -.30, variation: 1});

export function morphose(position = 1) {
  const p = clamp(num(position, 1), 0, 1);
  return {
    position: p,
    felt: MORPHOSE.felt * p,
    touch: .35 + (MORPHOSE.touch - .35) * p,
    body: MORPHOSE.body * p,
    air: MORPHOSE.air * p,
    variation: MORPHOSE.variation * p
  };
}

/**
 * Felt is a timbre, not a volume: brightness moves continuously, the soft pedal only
 * engages past a threshold and releases lower down, so a macro sweep cannot make it blink.
 */
export function feltControls(state = {}, previous = null) {
  const felt = fraction(state.felt);
  const intensity = fraction(state.intensity, 1);
  const f = felt * intensity;
  const brightness = Math.round(64 - 48 * f);
  const engaged = previous == null ? f >= .6 : f >= .62 || (f > .5 && previous);
  return {felt: f, brightness, soft: engaged ? 127 : 0};
}

/** Deterministic jitter in [-1, 1]: same note, same index, same seed, same value. */
export function jitter(note, index, seed = 0) {
  let h = (Math.imul(note | 0, 2654435761) ^ Math.imul(index | 0, 40503) ^ Math.imul(seed | 0, 2246822519)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** 14-bit velocity: CC88 carries the MSB, the note carries the LSB. */
export function velocity14(prefix, value) {
  return ((clamp(num(prefix), 0, 127) << 7) | clamp(num(value), 0, 127));
}

export function split14(value) {
  const v = clamp(Math.round(num(value)), 1, 16383);
  return [(v >> 7) & 0x7F, v & 0x7F];
}

/**
 * Velocity law. At touch .35 and no felt it reproduces the curve proven on the CLP-825,
 * then three musical refinements are added: register balance (the bass keeps body, the
 * treble lightens), a variation of at most ±1.5 units so repeated notes are not clones,
 * and a floor of 1 so a real pp is never swallowed.
 */
export function velocity(value, state = {}, note = 60, variation = 0, index = 0, max = 127) {
  const v = clamp(Math.round(num(value)), 1, max);
  const felt = fraction(state.felt);
  const touch = fraction(state.touch, .35);
  const body = num(state.body);
  const air = num(state.air);
  const r = registerOf(note);
  // Every macro at zero means the instrument keeps its own touch: a true pass-through,
  // so the expressive stream is never altered by accident.
  if (!felt && !touch && !body && !air && !variation) return clamp(Math.round(v), 1, max);
  const scale = max / 127;
  const exponent = .3 * felt + .4 * touch;
  let out = v * Math.pow(v / max, exponent) * (1 - .18 * felt);
  out *= 1 + .05 * (.5 - r) + .04 * body * (1 - r) + .05 * air * r;
  if (variation > 0 && v > 8 * scale) out += clamp(variation, 0, 1) * 1.5 * scale * jitter(note, index, 0x0b3a1);
  // Without felt the top of the dynamic range stays untouched: register balance must
  // never turn a fortissimo into a mezzoforte.
  if (v === max && felt === 0) return max;
  return clamp(Math.round(out), 1, max);
}

/**
 * Pedal mapping. Sustain keeps every intermediate value, because half-pedalling lives
 * there; soft is merged with the felt target and never lowered below it.
 */
export function pedal(cc, value, state = {}, previous = null) {
  const v = clamp(Math.round(num(value)), 0, 127);
  if (!PEDAL_CCS.includes(cc)) return null;
  if (cc === SOFT) {
    const felt = feltControls(state, previous);
    return Math.max(v, felt.soft);
  }
  return v;
}

export function pedalDown(value) {
  return num(value) >= 64;
}

/**
 * Only the messages the CLP-825 was proven to accept are forwarded: three-byte
 * note/controller traffic on the played channel. Active Sensing (0xFE), clock,
 * SysEx and out-of-keyboard notes stop here instead of reaching the piano.
 */
export function accept(data, source) {
  if (!data || data.length !== 3) return null;
  const status = data[0];
  if (status >= 0xF0) return null;
  if ((status & 15) !== source) return null;
  const type = status & 0xF0;
  const [, a, b] = data;
  if (type === 0x90) return inKeyboard(a) ? (b > 0 ? [0x90 | source, a, b] : [0x80 | source, a, 0]) : null;
  if (type === 0x80) return inKeyboard(a) ? [0x80 | source, a, 0] : null;
  if (type === 0xB0) return PASS_CCS.includes(a) ? [0xB0 | source, a, b] : null;
  // Polyphonic aftertouch addresses one note: it must never be collapsed or reordered.
  if (type === 0xA0) return inKeyboard(a) ? [0xA0 | source, a, b] : null;
  if (type === 0xE0) return [0xE0 | source, a, b];
  return null;
}

/**
 * Tracks what is actually sounding so no key can stay stuck: a note-off is only sent
 * for a note that was started, a retrigger replaces the previous one, and panic()
 * empties everything, including the pedals.
 */
export class Notes {
  constructor() {
    this.held = new Map();
  }

  on(note, at = 0) {
    const retrigger = this.held.has(note);
    this.held.set(note, at);
    return {retrigger, send: retrigger ? [0x80, note] : null};
  }

  off(note) {
    return this.held.delete(note);
  }

  get size() {
    return this.held.size;
  }

  panic(channel = 0) {
    const offs = [...this.held.keys()].map(note => [0x80 | channel, note, 0]);
    this.held.clear();
    return offs.concat([[0xB0 | channel, 123, 0], [0xB0 | channel, 120, 0], [0xB0 | channel, SUSTAIN, 0], [0xB0 | channel, SOSTENUTO, 0]]);
  }
}

/** Everything the live path needs, from one macro state. */
export function engineState(values = {}) {
  const felt = clamp(num(values.felt) / 100, 0, 1);
  const touch = clamp(num(values.touch, 35) / 100, 0, 1);
  const position = clamp(num(values.intensity, 100) / 100, 0, 1);
  const m = morphose(position);
  const felted = clamp(felt * .35 + m.felt * .65, 0, 1);
  return {
    felt: felted,
    touch: touch * .6 + m.touch * .4,
    body: m.body,
    air: m.air,
    variation: m.variation,
    morphose: m.position
  };
}
