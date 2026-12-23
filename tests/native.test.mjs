import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../native-bridge.js', import.meta.url), 'utf8');

const DRY = [{id: '2', label: 'Microphone interne', usb: false, yamaha: false, microphone: true}];
const PIANO = [{id: '7', label: 'Yamaha CLP-825 · USB', usb: true, yamaha: true, microphone: false}];

function boot(native) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch: async () => ({ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), json: async () => []}),
    AudioContext: class {
      constructor() { this.state = 'running'; }
      async decodeAudioData() { return {sampleRate: 48_000, duration: 1}; }
      async close() {}
      async resume() {}
    },
    localStorage: {getItem: () => null, setItem: () => {}}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.navigator = {mediaDevices: {}};
  sandbox.performance = {now: () => 0};
  if (native) sandbox.PianoNative = native;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return sandbox;
}

function stub(overrides = {}) {
  const calls = [];
  const base = {
    audioInputs: () => JSON.stringify([...DRY, ...PIANO]),
    audioOutputs: () => JSON.stringify([{id: '9', label: 'Yamaha CLP-825 · USB', usb: true, yamaha: true, microphone: false}]),
    midiDevices: () => JSON.stringify({
      inputs: [{id: '1', name: 'CLP-825 · entrée'}],
      outputs: [{id: '1', name: 'CLP-825 · sortie'}]
    }),
    midiOpen: (input, output) => {
      calls.push(['open', input, output]);
      return '{}';
    },
    midiSend: (csv, ms) => calls.push(['send', csv, ms]),
    midiClear: () => calls.push(['clear']),
    midiPanic: () => calls.push(['panic']),
    start: (id, sink) => {
      calls.push(['start', id, sink]);
      return JSON.stringify({input: 'Yamaha CLP-825 · USB', output: 'Sortie USB', rate: 48_000, frames: 256, latency: 5.3});
    },
    stop: () => calls.push(['stop']),
    setParams: json => calls.push(['params', json]),
    setAmbience: (kind, level) => calls.push(['ambience', kind, level]),
    note: csv => calls.push(['note', csv]),
    mute: () => calls.push(['mute']),
    scan: () => true,
    scanState: () => JSON.stringify({done: true, sustained: false, returnDb: -84, rate: 48_000}),
    freshSignal: () => true,
    enable: () => false,
    meter: () => JSON.stringify({rms: -6, peak: -3, out: -12, rate: 48_000, running: true, enabled: true}),
    startRecording: () => true,
    stopRecording: () => '/data/user/0/dev.pianobasique.app/files/audio/prise-1.wav',
    startCapture: ms => {
      calls.push(['startCapture', ms]);
      return true;
    },
    stopCapture: () => {
      calls.push(['stopCapture']);
      return '/data/user/0/dev.pianobasique.app/files/audio/prise-1.wav';
    },
    capabilities: () => JSON.stringify({native: true, engine: 'audiotrack-low-latency'})
  };
  return {native: {...base, ...overrides}, calls};
}

// 1. On the web the bridge is inert: the PWA keeps Web MIDI and WebAudio.
const web = boot(null);
assert.equal(web.__PIANOBASIQUE_NATIVE__, undefined, 'Aucune trace sur le Web');
assert.equal(web.PianoAudio, undefined);
assert.equal(web.NativeLive, undefined);

// 2. Native audio routing: only an identified USB piano input, microphones always refused.
const {native, calls} = stub();
const android = boot(native);
assert.equal(android.__PIANOBASIQUE_NATIVE__, true);
const inputs = android.PianoAudio.inputs();
assert.equal(android.PianoAudio.pickInput(''), '7', 'Entrée USB Yamaha sélectionnée');
assert.equal(android.PianoAudio.pickInput('2'), '7', 'Un micro choisi est remplacé par le piano');
assert.equal(android.PianoAudio.pickInput('7'), '7', 'Le choix explicite est conservé');

const onlyMics = stub({audioInputs: () => JSON.stringify(DRY)});
const micOnly = boot(onlyMics.native);
assert.equal(micOnly.PianoAudio.pickInput(''), '', 'Aucun basculement vers le micro');
const ambiguous = stub({audioInputs: () => JSON.stringify([
  {id: '3', label: 'USB Audio 1', usb: true, yamaha: false, microphone: false},
  {id: '4', label: 'USB Audio 2', usb: true, yamaha: false, microphone: false}
])});
assert.equal(boot(ambiguous.native).PianoAudio.pickInput(''), '', 'Ambiguïté : aucun choix silencieux');
assert.ok(inputs.length >= 2);

// 3. Web MIDI shim: enumeration, opening, delivery and sending.
const access = await android.navigator.requestMIDIAccess();
assert.equal(access.inputs.size, 1);
assert.equal(access.outputs.size, 1);
const inPort = [...access.inputs.values()][0];
const outPort = [...access.outputs.values()][0];
assert.equal(inPort.name, 'CLP-825 · entrée');
assert.equal(inPort.state, 'connected');

const received = [];
inPort.addEventListener('midimessage', event => received.push([...event.data]));
await inPort.open();
assert.deepEqual(calls.at(-1), ['open', '1', ''], 'Ouverture de l’entrée native');
android.__pianoNativeEvent(JSON.stringify({type: 'midi', direction: 'in', data: [144, 60, 80]}));
assert.deepEqual(received, [[144, 60, 80]], 'Message du piano transmis au clavier virtuel');

await outPort.open();
assert.deepEqual(calls.at(-1), ['open', '1', '1'], 'Entrée et sortie ouvertes ensemble');
outPort.send([176, 64, 127], 120);
assert.deepEqual(calls.at(-1), ['send', '176,64,127', 120], 'Message différé transmis tel quel');

// 4. Native live engine: probe, guard, meters.
const live = new android.NativeLive(() => {});
assert.equal(live.active, false);
await live.open('7', '9');
assert.equal(live.active, true);
assert.ok(calls.some(c => c[0] === 'start' && c[1] === '7' && c[2] === '9'));
assert.equal(live.outputLabel, 'Sortie USB');
live.setParams({wet: 0.2, seconds: 2});
assert.ok(calls.some(([name]) => name === 'params'), 'Macros transmises au moteur natif');
live.setAmbienceKind('rain', 0.4);
assert.deepEqual(calls.at(-1), ['ambience', 'rain', 0.4]);

const scanned = await live.scan();
assert.equal(scanned.rate, 48_000);
assert.equal(live.scanning, false);
assert.equal(live.enable(), false, 'Le moteur décide, la vue ne force rien');

const meter = live.meter();
assert.ok(Math.abs(meter.input - 0.501) < 0.01, 'Les dBFS sont convertis en niveau linéaire');
assert.ok(meter.output < meter.input);

const buffer = await live.stopRecording();
assert.equal(buffer.sampleRate, 48_000, 'La capture native est décodée pour le rendu partagé');
await live.close();
assert.equal(live.active, false);

// 5. Anti-larsen: a sustained return is refused, never a single musical peak.
const feedback = stub({
  scanState: () => JSON.stringify({done: true, sustained: true, returnDb: -31, rate: 48_000})
});
const guardedSandbox = boot(feedback.native);
const guardedLive = new guardedSandbox.NativeLive(() => {});
await guardedLive.open('7', '9');
await assert.rejects(() => guardedLive.scan(), /bouclé/, 'Larsen soutenu refusé');
assert.equal(guardedLive.scanning, false);

// 6. Rendered capture replays the take through the piano and records natively.
const job = android.PianoCapture(
  [{t: 0, d: [144, 60, 90]}, {t: 500, d: [128, 60, 0]}],
  outPort,
  {nativeTake: null, inputId: '7', outputId: '9'}
);
const captured = await job.promise;
assert.equal(captured.sampleRate, 48_000);
assert.ok(calls.some(([name]) => name === 'startCapture'));
assert.ok(calls.some(([name]) => name === 'stopCapture'));
assert.equal(typeof job.cancel, 'function');
