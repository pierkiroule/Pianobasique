import assert from 'node:assert/strict';
import {
  KEY_LOW, KEY_HIGH, SUSTAIN, SOSTENUTO, SOFT,
  accept, engineState, feltControls, inKeyboard, jitter, morphose, Notes, pedal, pedalDown, registerOf, velocity
} from '../lutherie.js';

const keys = [];
for (let note = KEY_LOW; note <= KEY_HIGH; note++) keys.push(note);

// --- the 88 keys -----------------------------------------------------------
assert.equal(keys.length, 88, '88 touches');
for (const note of keys) {
  assert.ok(inKeyboard(note), 'touche dans le clavier : ' + note);
  const v = velocity(64, engineState({}), note);
  assert.ok(v >= 1 && v <= 127, 'vélocité bornée : ' + note);
}
assert.equal(inKeyboard(KEY_LOW - 1), false, 'sous le clavier');
assert.equal(inKeyboard(KEY_HIGH + 1), false, 'au-dessus du clavier');

// --- velocity law ----------------------------------------------------------
const neutral = {touch: .35};
const state = engineState({});
for (const note of keys) {
  let previous = 0;
  for (let v = 1; v <= 127; v++) {
    const out = velocity(v, neutral, note);
    assert.ok(out >= previous, 'courbe croissante : ' + note + ' @' + v);
    previous = out;
  }
  assert.equal(velocity(127, neutral, note), 127, 'forte intacte : ' + note);
  assert.equal(velocity(1, neutral, note), 1, 'pianissimo jamais nul : ' + note);
}

// Felt lowers the top end more than the soft end: that is a timbre, not a fader.
const open = velocity(100, engineState({felt: 0, intensity: 0}), 64);
const felted = velocity(100, engineState({felt: 100, intensity: 100}), 64);
assert.ok(felted < open, 'feutre adoucit la forte');
assert.ok(velocity(10, engineState({felt: 100, intensity: 100}), 64) >= 1, 'feutre garde le pp audible');

// Register balance is gentle and continuous.
const low = velocity(80, neutral, 24), mid = velocity(80, neutral, 64), high = velocity(80, neutral, 100);
assert.ok(low >= mid && mid >= high, 'graves portés, aigus allégés');
assert.ok(low - high <= 8, 'équilibre discret, pas un traitement');

// Proven curve preserved at touch 35 %, no felt: the CLP-825 reference.
assert.equal(velocity(20, {touch: .35}, 64), 15, 'courbe éprouvée à 35 %');

// --- micro-variations ------------------------------------------------------
const a = velocity(64, {touch: .35, variation: 1}, 60, 1, 1);
const b = velocity(64, {touch: .35, variation: 1}, 60, 1, 1);
assert.equal(a, b, 'variation déterministe');
const seen = new Set();
for (let i = 0; i < 32; i++) seen.add(velocity(64, {touch: .35, variation: 1}, 60, 1, i));
assert.ok(seen.size > 1, 'les répétitions ne sont pas des clones');
const base = velocity(64, {touch: .35}, 60);
for (let i = 0; i < 64; i++) {
  const v = velocity(64, {touch: .35, variation: 1}, 60, 1, i);
  assert.ok(Math.abs(v - base) <= 2, 'variation bornée à ±2 unités');
}
assert.equal(velocity(64, {touch: .35, variation: 1}, 60, 0, 7), base, 'variation nulle : aucune micro-fluctuation');
assert.ok(jitter(60, 1, 2) >= -1 && jitter(60, 1, 2) <= 1, 'jitter borné');

// --- one morphose, progressive --------------------------------------------
const zero = morphose(0), one = morphose(1), half = morphose(.5);
assert.equal(zero.felt, 0, 'Original sans feutre');
assert.equal(zero.variation, 0, 'Original sans variation');
assert.ok(one.felt > 0 && one.variation > 0, 'morphose active');
assert.ok(half.felt > zero.felt && half.felt < one.felt, 'macro progressive');
for (let p = 0; p <= 1; p += .1) {
  const m = morphose(p);
  assert.ok(m.felt >= 0 && m.felt <= 1 && m.touch >= 0 && m.touch <= 1, 'morphose stable');
}
assert.equal(morphose(5).position, 1, 'morphose bornée');

// --- felt controls: CC74 continuous, CC67 with hysteresis ------------------
const cool = feltControls({felt: 30}, false);
assert.ok(cool.brightness < 64 && cool.brightness > 16, 'CC74 continu');
assert.equal(cool.soft, 0, 'pédale douce hors seuil');
assert.equal(feltControls({felt: 70}, false).soft, 127, 'pédale douce engagée');
assert.equal(feltControls({felt: 55}, true).soft, 127, 'hystérésis : reste engagée');
assert.equal(feltControls({felt: 55}, false).soft, 0, 'hystérésis : ne s engage pas trop tôt');
assert.equal(feltControls({felt: 40}, true).soft, 0, 'hystérésis : relâche en dessous');

// --- pedals ---------------------------------------------------------------
assert.equal(pedal(SUSTAIN, 64, {}, null), 64, 'demi-pédale conservée');
assert.equal(pedal(SUSTAIN, 37, {}, null), 37, 'valeur intermédiaire conservée');
assert.equal(pedal(SOSTENUTO, 100, {}, null), 100, 'sostenuto transmis');
assert.equal(pedal(SOFT, 0, {felt: 90}, null), 127, 'pédale douce jamais sous le feutre');
assert.equal(pedal(SOFT, 127, {felt: 0}, null), 127, 'pédale douce physique respectée');
assert.equal(pedal(7, 100, {}, null), null, 'CC non validé filtré');
assert.equal(pedalDown(64), true, 'seuil de pédale');
assert.equal(pedalDown(63), false, 'seuil de pédale bas');

// --- message hygiene ------------------------------------------------------
assert.equal(accept([0xFE], 0), null, 'Active Sensing filtré');
assert.equal(accept([0xF8], 0), null, 'horloge filtrée');
assert.equal(accept([0xF0, 0x43, 0x10], 0), null, 'SysEx filtré');
assert.equal(accept([0x90, 60], 0), null, 'trame incomplète filtrée');
assert.deepEqual(accept([0x90, 60, 80], 0), [0x90, 60, 80], 'note-on transmis');
assert.deepEqual(accept([0x90, 60, 0], 0), [0x80, 60, 0], 'note-on 0 normalisé en note-off');
assert.deepEqual(accept([0x80, 60, 64], 0), [0x80, 60, 0], 'note-off normalisé');
assert.deepEqual(accept([0xB0, 64, 90], 0), [0xB0, 64, 90], 'pédale transmise');
// Le flux du piano n'est pas censuré : un contrôleur qu'il émet est relayé tel quel.
assert.deepEqual(accept([0xB0, 74, 20], 0), [0xB0, 74, 20], 'CC74 entrant relayé');
assert.deepEqual(accept([0xB0, 19, 16], 0), [0xB0, 19, 16], 'accélération de touche préservée');
assert.deepEqual(accept([0xB0, 88, 64], 0), [0xB0, 88, 64], 'préfixe haute résolution préservé');
assert.deepEqual(accept([0xA0, 64, 77], 0), [0xA0, 64, 77], 'aftertouch polyphonique préservé');
assert.deepEqual(accept([0xE0, 0, 64], 0), [0xE0, 0, 64], 'pitch bend préservé');
assert.equal(accept([0xB0, 3, 20], 0), null, 'contrôleur inconnu ignoré');
assert.equal(accept([0x91, 60, 80], 0), null, 'autre canal ignoré');
assert.equal(accept([0x90, 20, 80], 0), null, 'note hors clavier filtrée');

// --- no stuck note --------------------------------------------------------
const notes = new Notes();
assert.equal(notes.on(60).retrigger, false, 'première attaque');
assert.equal(notes.off(60), true, 'relâchement suivi');
assert.equal(notes.off(60), false, 'pas de note-off orphelin');
notes.on(60); notes.on(60);
assert.equal(notes.size, 1, 'retrigger ne duplique pas');
const panic = notes.panic(3);
assert.equal(notes.size, 0, 'panic vide les notes');
assert.ok(panic.some(d => d[1] === 123 && d[0] === 0xB3), 'panic coupe toutes les notes');
assert.ok(panic.some(d => d[1] === SUSTAIN && d[0] === 0xB3), 'panic relâche le sustain');

// --- engine state from the seven macros -----------------------------------
const s0 = engineState({felt: 0, touch: 35, intensity: 0});
const s1 = engineState({felt: 50, touch: 35, intensity: 100});
assert.equal(s0.variation, 0, 'Original : aucune variation');
assert.ok(s1.felt > s0.felt, 'Morphose feutre');
assert.ok(s1.variation > 0, 'Morphose vivante');
assert.ok(registerOf(KEY_LOW) === 0 && registerOf(KEY_HIGH) === 1, 'registre normalisé');

console.log('Lutherie MIDI : 88 touches, courbes, feutre, pédales, hygiène des trames et notes bloquées cohérents.');
