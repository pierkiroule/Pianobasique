// Yamaha CLP-825 capability map.
// `verified` is the only status the engine may use on its own. Everything else needs a
// measured scan: the Acoustic Lab showed that a standard CC can exist in the MIDI spec
// and still do nothing on this instrument.
export const STATUSES = Object.freeze(['verified', 'read_only', 'untested', 'no_response']);
export const AUTO = 'verified';

export function parseProfile(json) {
  const profile = typeof json === 'string' ? JSON.parse(json) : json;
  if (!profile || !profile.instrument || !Array.isArray(profile.controlChange)) throw Error('Profil Yamaha invalide.');
  const seen = new Set();
  for (const entry of profile.controlChange) {
    if (!Number.isInteger(entry.cc) || entry.cc < 0 || entry.cc > 127) throw Error('CC hors plage : ' + entry.cc);
    if (!STATUSES.includes(entry.status)) throw Error('Statut inconnu pour CC' + entry.cc + ' : ' + entry.status);
    if (seen.has(entry.cc)) throw Error('CC en double : ' + entry.cc);
    seen.add(entry.cc);
  }
  const {low, high} = profile.instrument.keys || {};
  if (low !== 21 || high !== 108) throw Error('Clavier attendu : 21…108.');
  return profile;
}

export function ccEntry(profile, cc) {
  return profile.controlChange.find(entry => entry.cc === cc) || null;
}

export function ccStatus(profile, cc) {
  return ccEntry(profile, cc)?.status || 'untested';
}

export function canAutoUse(profile, cc) {
  return ccStatus(profile, cc) === AUTO;
}

/** Controllers the engine may send without a scan. */
export function autoControllers(profile) {
  return profile.controlChange.filter(entry => entry.status === AUTO && entry.auto !== false).map(entry => entry.cc);
}

/** Controllers a measured scan should still settle, with the value to try. */
export function probeTargets(profile) {
  return profile.controlChange
    .filter(entry => entry.probeSafe && (entry.status === 'untested' || entry.status === 'no_response'))
    .map(entry => ({cc: entry.cc, value: entry.probeValue ?? 0, restore: entry.default ?? 0, function: entry.function}));
}

/**
 * A scan changes the status of one controller only. The profile stays the single
 * reference: nothing is written back to this file without a hardware run.
 */
export function withResult(profile, cc, status, evidence) {
  if (!STATUSES.includes(status)) throw Error('Statut inconnu : ' + status);
  const next = {...profile, controlChange: profile.controlChange.map(entry =>
    entry.cc === cc ? {...entry, status, evidence: evidence ?? entry.evidence} : entry)};
  return parseProfile(next);
}

let cached = null;

/** The JSON profile is the single reference; a missing file must not block playing. */
export async function loadProfile(url = './yamaha-clp825-profile.json') {
  if (cached) return cached;
  const response = await fetch(url, {cache: 'no-cache'});
  if (!response.ok) throw Error('Profil Yamaha indisponible : ' + response.status);
  cached = parseProfile(await response.json());
  return cached;
}

export function resetProfileCache() {
  cached = null;
}

export function describe(profile) {
  const counts = STATUSES.map(status => [status, profile.controlChange.filter(entry => entry.status === status).length]);
  return {
    instrument: profile.instrument.model + ' · firmware ' + profile.instrument.firmware,
    keys: profile.instrument.keys,
    counts: Object.fromEntries(counts),
    automatic: autoControllers(profile),
    toScan: probeTargets(profile).map(entry => entry.cc)
  };
}
