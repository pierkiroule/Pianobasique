// Guards the V22 acoustic reference: it must be regenerated from the published PWA sources and
// stay in the range the comparative Kotlin tests assert against.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const committed = new URL('../android/app/src/test/resources/v22-reference.json', import.meta.url);
const directory = mkdtempSync(join(tmpdir(), 'v22-'));
const fresh = join(directory, 'v22-reference.json');

execFileSync(process.execPath, [new URL('./v22-reference.mjs', import.meta.url).pathname, fresh], {stdio: 'ignore'});

const reference = JSON.parse(readFileSync(committed, 'utf8'));
const regenerated = JSON.parse(readFileSync(fresh, 'utf8'));

assert.deepEqual(regenerated, reference, 'Référence V22 obsolète : relancer node tests/v22-reference.mjs');

const impulse = reference.impulse;
assert.equal(impulse.length, 105600, '2,2 s à 48 kHz');
assert.ok(Math.abs(impulse.peak - 0.27) < 0.02, 'crête normalisée par l’énergie : ' + impulse.peak);
assert.ok(impulse.correlation < 0.1, 'canaux décorrélés : ' + impulse.correlation);
assert.ok(impulse.decaySeconds > 1.4 && impulse.decaySeconds < 2.2, 'décroissance proche de 2,2 s : ' + impulse.decaySeconds);

const positions = impulse.reflections.map(item => item.ms);
for (const target of [32, 56, 88, 124]) {
  assert.ok(positions.some(ms => Math.abs(ms - target) < 5), `réflexion attendue vers ${target} ms : ${positions}`);
}
const amplitudes = impulse.reflections.map(item => item.amp);
for (let i = 1; i < amplitudes.length; i++) {
  assert.ok(amplitudes[i] < amplitudes[i - 1], 'réflexions décroissantes');
}

const energy = Object.values(impulse.bands).reduce((a, b) => a + b, 0);
assert.ok(Math.abs(energy - 1) < 0.01, 'bandes normalisées');
// makeImpulse builds a broadband noise: octave-band energy grows with the number of bins,
// and the very low end stays weak, so the tail never sounds boomy.
assert.ok(impulse.bands['8000'] > impulse.bands['1000'], 'réverbération large bande');
assert.ok(impulse.bands['63'] < impulse.bands['125'], 'aucune bosse dans le grave');

assert.equal(reference.fx.length, 27, 'grille des niveaux wet/delay');
for (const item of reference.fx) {
  assert.ok(item.wetOut >= 0 && item.wetOut <= 0.85, 'wet plafonné à 0,85');
  assert.ok(item.delayOut >= 0 && item.delayOut <= 0.8, 'delay plafonné à 0,8');
}
assert.ok(reference.fx.some(item => item.wetOut === 0), 'intensité nulle coupe le wet');
assert.ok(reference.fx.some(item => item.delayOut === 0), 'delay nul sans effet');

for (const item of reference.mics) {
  assert.ok(item.clamped >= 1 && item.clamped <= 1.25, 'largeur bornée 1..1,25 comme la V22');
  assert.ok(Math.abs(item.direct + item.cross - 1) < 1e-6, 'matrice virtualMics unitaire');
}

assert.equal(reference.limiter.length, 6);
assert.ok(reference.limiter[0].gain === 1, 'transparence sous le seuil');
assert.ok(reference.limiter.at(-1).gain < 0.5, 'réduction au-dessus du seuil');

assert.deepEqual(reference.delayTapLevels, [0.62, 0.29, 0.13]);
assert.ok(reference.matter.every(item => item.amplitude > 0 && item.amplitude <= 0.12));

console.log('Référence V22 : IR, gain staging, micros virtuels, délai, limiteur et mécaniques cohérents.');
