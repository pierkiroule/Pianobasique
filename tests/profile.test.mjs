import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {autoControllers, canAutoUse, ccStatus, describe, parseProfile, probeTargets, STATUSES, withResult} from '../midi-profile.js';
import {DEFAULT_THRESHOLDS, MidiScan, scanPlan} from '../midi-scan.js';

const profile = parseProfile(readFileSync(new URL('../yamaha-clp825-profile.json', import.meta.url), 'utf8'));

// --- the profile itself ----------------------------------------------------
assert.equal(profile.instrument.model, 'Clavinova CLP-825');
assert.equal(profile.instrument.keys.low, 21);
assert.equal(profile.instrument.keys.high, 108);
assert.equal(profile.instrument.identityReply, 'F0 7E 7F 06 02 43 00 43 53 1F 00 00 00 7F F7');
for (const entry of profile.controlChange) assert.ok(STATUSES.includes(entry.status), 'statut valide : CC' + entry.cc);

// Only what was demonstrated on this instrument is usable automatically.
assert.equal(ccStatus(profile, 10), 'verified', 'CC10 validé');
assert.equal(ccStatus(profile, 74), 'no_response', 'CC74 sans effet constaté');
assert.equal(ccStatus(profile, 67), 'no_response', 'CC67 sans effet constaté');
assert.equal(ccStatus(profile, 91), 'untested', 'CC91 jamais confirmé');
assert.equal(canAutoUse(profile, 74), false, 'CC74 interdit en automatique');
assert.ok(!autoControllers(profile).includes(74), 'aucune brillance automatique');
assert.ok(!autoControllers(profile).includes(91), 'aucune réverbération automatique');
assert.ok(autoControllers(profile).includes(10), 'panoramique utilisable');

// The SysEx map keeps reads and writes apart: a positive read is not a proof of a write.
assert.equal(profile.systemExclusive.fragments.find(f => f.address === '02 02 00 01').status, 'read_only');
assert.equal(profile.systemExclusive.fragments.find(f => f.address === '0C 00 0B 01').status, 'no_response');

// --- documented voice banks ----------------------------------------------
const bosendorfer = profile.voiceBanks.find(v => v.name === 'Bösendorfer Imperial');
assert.deepEqual([bosendorfer.msb, bosendorfer.lsb, bosendorfer.program], [108, 6, 0], 'banque Bösendorfer documentée');
assert.equal(profile.voiceBanks.find(v => v.name === 'CFX Grand').lsb, 0, 'banque CFX documentée');
assert.ok(profile.voiceBanks.every(v => v.verified), 'banques documentées');

// --- expressive stream is declared, not transformed -----------------------
const expressive = profile.expressive;
assert.equal(expressive.highResolutionVelocity.prefixCC, 88, 'préfixe CC88');
assert.equal(expressive.keyAcceleration.cc, 19, 'accélération sur CC19');
assert.match(expressive.rule, /ordre/, 'règle d’ordre explicite');
assert.match(profile.rules.sysEx, /somme de contrôle/, 'SysEx non injecté sans message certifié');

// --- scan plan ------------------------------------------------------------
const plan = scanPlan(profile);
assert.equal(plan[0].cc, 10, 'le contrôle connu passe en premier');
assert.equal(plan[0].kind, 'control');
const targets = probeTargets(profile).map(t => t.cc);
for (const cc of [74, 91, 93, 71, 72, 73, 67]) assert.ok(targets.includes(cc), 'à sonder : CC' + cc);
for (const cc of [120, 121, 123]) assert.ok(!targets.some(t => t.cc === cc), 'messages de mode jamais sondés');

// --- simulated instrument -------------------------------------------------
// CC91 and CC71 change the timbre, CC93 and CC74 do nothing: the scan must tell them apart.
function piano() {
  const state = {10: 64, 74: 64, 91: 0, 93: 0, 71: 64, 72: 64, 73: 64, 67: 0};
  const sent = [];
  return {
    sent, state,
    send(bytes) {
      sent.push([...bytes]);
      if ((bytes[0] & 0xF0) === 0xB0) state[bytes[1]] = bytes[2];
    },
    measure() {
      const pan = (state[10] - 64) / 64;
      const air = state[91] / 127;
      const resonance = state[71] / 127;
      return {
        centroid: 1800 * (1 + .25 * air + .18 * resonance) * (1 - .03 * Math.abs(pan)),
        rms: .08 * (1 + .10 * air),
        balance: pan * .25
      };
    }
  };
}

const fake = piano();
const scan = new MidiScan({send: fake.send, measure: fake.measure, wait: async () => {}, repetitions: 2});
const outcome = await scan.run(profile);
assert.equal(outcome.ok, true, 'scan conduit');
assert.ok(outcome.results[0].kind === 'control' && outcome.results[0].effect, 'contrôle CC10 concluant');

const statusOf = cc => outcome.results.find(r => r.cc === cc).status;
assert.equal(statusOf(91), 'verified', 'CC91 mesure un effet');
assert.equal(statusOf(71), 'verified', 'CC71 mesure un effet');
assert.equal(statusOf(93), 'no_response', 'CC93 ne fait rien');
assert.equal(statusOf(74), 'no_response', 'CC74 reste sans effet');

const updated = outcome.profile;
assert.equal(ccStatus(updated, 91), 'verified', 'le profil apprend la réverbération');
assert.ok(canAutoUse(updated, 91), 'CC91 devient utilisable');
assert.equal(ccStatus(updated, 93), 'no_response', 'CC93 reste écarté');
assert.ok(autoControllers(updated).includes(91), 'liste automatique à jour');

// Every probed controller is restored to its default after the measurement.
for (const entry of profile.controlChange.filter(e => e.probeSafe)) {
  const restore = fake.sent.filter(b => (b[0] & 0xF0) === 0xB0 && b[1] === entry.cc).at(-1);
  if (restore) assert.equal(restore[2], entry.default ?? 0, 'valeur restaurée : CC' + entry.cc);
}

// A silent measurement chain must not condemn every controller.
const dead = {send() {}, measure: () => ({centroid: 0, rms: 0, balance: 0})};
const blind = await new MidiScan({send: dead.send, measure: dead.measure, wait: async () => {}}).run(profile);
assert.equal(blind.ok, false, 'scan interrompu');
assert.equal(blind.reason, 'control', 'cause : contrôle muet');
assert.equal(blind.results.length, 1, 'aucun verdict sur les autres');
assert.equal(ccStatus(blind.profile, 74), 'no_response', 'profil inchangé après échec');

// Thresholds are explicit, so a reviewer can see what "an effect" means.
assert.deepEqual(DEFAULT_THRESHOLDS, {centroid: .03, rmsDb: 1, balance: .06});

// --- editing rules --------------------------------------------------------
const bumped = withResult(profile, 93, 'verified', 'mesuré');
assert.equal(ccStatus(bumped, 93), 'verified');
assert.throws(() => withResult(profile, 93, 'peut-être'), 'statut inconnu refusé');
assert.throws(() => parseProfile({...profile, instrument: {...profile.instrument, keys: {low: 24, high: 108}}}), 'clavier non conforme refusé');
assert.throws(() => parseProfile({...profile, controlChange: [...profile.controlChange, {cc: 10, status: 'verified'}]}), 'doublon refusé');

const summary = describe(profile);
assert.equal(summary.instrument, 'Clavinova CLP-825 · firmware 1.02');
assert.ok(summary.counts.verified >= 3 && summary.counts.untested >= 5, 'décompte des statuts');
assert.ok(summary.toScan.includes(91), 'réverbération à sonder');

console.log('Profil CLP-825 : statuts, verrouillage automatique, scan mesuré, restauration et garde-fou cohérents.');
