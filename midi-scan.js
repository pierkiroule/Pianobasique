// Deep MIDI scan: measures whether a controller actually changes what the CLP-825 plays.
// Nothing here captures audio itself — the caller injects `measure()`, which reads the
// USB capture and returns {centroid, rms, balance}. That keeps the scan testable and
// forces the decision to rest on a measurement, not on a hunch.
import {ccEntry, ccStatus, probeTargets, withResult} from './midi-profile.js';

export const CONTROL_CC = 10;
export const DEFAULT_THRESHOLDS = Object.freeze({centroid: .03, rmsDb: 1, balance: .06});
const NOTE_MS = 700;
const GAP_MS = 120;

export function scanPlan(profile, {control = true} = {}) {
  const plan = [];
  if (control && ccStatus(profile, CONTROL_CC) === 'verified') {
    plan.push({cc: CONTROL_CC, kind: 'control', value: ccEntry(profile, CONTROL_CC).probeValue ?? 40, restore: ccEntry(profile, CONTROL_CC).default ?? 64});
  }
  for (const target of probeTargets(profile)) {
    if (target.cc === CONTROL_CC) continue;
    plan.push({cc: target.cc, kind: 'probe', value: target.value, restore: target.restore});
  }
  return plan;
}

const db = x => 20 * Math.log10(Math.max(1e-9, x));

export function compare(before, after, thresholds = DEFAULT_THRESHOLDS) {
  const centroid = before.centroid > 0 ? (after.centroid - before.centroid) / before.centroid : 0;
  const rmsDb = db(after.rms) - db(before.rms);
  const balance = after.balance - before.balance;
  const effect = Math.abs(centroid) >= thresholds.centroid || Math.abs(rmsDb) >= thresholds.rmsDb || Math.abs(balance) >= thresholds.balance;
  return {centroid, rmsDb, balance, effect};
}

export class MidiScan {
  constructor({send, measure, wait = async () => {}, note = 60, velocity = 90, channel = 0, repetitions = 2, thresholds = {}}) {
    if (typeof send !== 'function' || typeof measure !== 'function') throw Error('Scan : send et measure requis.');
    Object.assign(this, {send, measure, wait, note, velocity, channel, repetitions, thresholds: {...DEFAULT_THRESHOLDS, ...thresholds}});
  }

  async play() {
    this.send([0x90 | this.channel, this.note, this.velocity]);
    await this.wait(NOTE_MS);
    const metrics = this.measure();
    this.send([0x80 | this.channel, this.note, 0]);
    await this.wait(GAP_MS);
    return metrics;
  }

  async average() {
    const samples = [];
    for (let i = 0; i < this.repetitions; i++) samples.push(await this.play());
    const n = samples.length || 1;
    return {
      centroid: samples.reduce((sum, s) => sum + (s.centroid || 0), 0) / n,
      rms: samples.reduce((sum, s) => sum + (s.rms || 0), 0) / n,
      balance: samples.reduce((sum, s) => sum + (s.balance || 0), 0) / n
    };
  }

  async probe({cc, value, restore}) {
    this.send([0xB0 | this.channel, cc, restore]);
    const before = await this.average();
    this.send([0xB0 | this.channel, cc, value]);
    const after = await this.average();
    this.send([0xB0 | this.channel, cc, restore]);
    return compare(before, after, this.thresholds);
  }

  /**
   * The known-good controller runs first. If it shows nothing, the measurement chain is
   * at fault (capture, routing, silence) and no conclusion may be drawn about the rest.
   */
  async run(profile, {control = true} = {}) {
    const results = [];
    for (const step of scanPlan(profile, {control})) {
      const delta = await this.probe(step);
      results.push({...step, ...delta, status: delta.effect ? 'verified' : 'no_response'});
      if (step.kind === 'control' && !delta.effect) {
        return {ok: false, reason: 'control', message: 'Le contrôle CC10 n’a produit aucune variation mesurable : capture ou routage à vérifier.', results, profile};
      }
    }
    let next = profile;
    for (const result of results) {
      if (result.kind === 'control') continue;
      next = withResult(next, result.cc, result.status,
        'Scan mesuré : centroïde ' + (result.centroid * 100).toFixed(1) + ' %, niveau ' + result.rmsDb.toFixed(1) +
        ' dB, balance ' + result.balance.toFixed(3) + (result.effect ? '' : ' — aucun effet mesurable'));
    }
    return {ok: true, results, profile: next, report: report(results, profile)};
  }
}

export function report(results, profile) {
  const probed = results.filter(result => result.kind !== 'control');
  return {
    instrument: profile.instrument.model,
    control: results.find(result => result.kind === 'control') || null,
    verified: probed.filter(result => result.effect).map(result => result.cc),
    silent: probed.filter(result => !result.effect).map(result => result.cc),
    detail: probed.map(result => ({
      cc: result.cc,
      function: ccEntry(profile, result.cc)?.function || '',
      status: result.status,
      centroid: Number((result.centroid * 100).toFixed(2)),
      rmsDb: Number(result.rmsDb.toFixed(2)),
      balance: Number(result.balance.toFixed(3))
    }))
  };
}
