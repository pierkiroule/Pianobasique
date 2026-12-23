// Android edition bridge. Loaded before the app module. On the web it returns at once, so the
// PWA keeps its own Web MIDI and WebAudio engines untouched.
(() => {
  const native = window.PianoNative;
  if (!native) return;
  window.__PIANOBASIQUE_NATIVE__ = true;

  const listeners = new Set();
  const notify = event => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        console.warn('piano-native', error);
      }
    }
  };
  window.__pianoNativeEvent = payload => {
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (event.type === 'midi') {
      const port = midiPorts.get(midiState.input);
      if (port && event.direction === 'in') port.deliver(event.data);
      return;
    }
    if (event.type === 'devices' && event.midi) refreshMidi(event.midi);
    if (event.type === 'device' && event.message) notify({ type: 'message', message: event.message });
    notify(event);
  };

  const call = (name, ...args) => {
    try {
      return native[name](...args);
    } catch (error) {
      throw new Error(String(error?.message || error).replace(/^[a-zA-Z.]*:?\s*/, ''));
    }
  };
  const parse = (name, ...args) => JSON.parse(call(name, ...args));
  const sleep = ms => new Promise(done => setTimeout(done, ms));

  // ---------- MIDI ----------
  const midiPorts = new Map();
  const midiState = { input: '', output: '' };
  const access = {
    inputs: new Map(),
    outputs: new Map(),
    sysexEnabled: false,
    onstatechange: null
  };

  class MidiPort {
    constructor(id, name, direction) {
      this.id = id;
      this.name = name;
      this.manufacturer = 'Android MIDI';
      this.type = direction;
      this.version = '1';
      this.state = 'connected';
      this.connection = 'closed';
      this.onmidimessage = null;
      this.listeners = new Set();
    }

    addEventListener(type, handler) {
      if (type === 'midimessage') this.listeners.add(handler);
    }

    removeEventListener(type, handler) {
      if (type === 'midimessage') this.listeners.delete(handler);
    }

    deliver(data) {
      const event = { data: new Uint8Array(data), target: this, currentTarget: this, timeStamp: performance.now() };
      try {
        this.onmidimessage?.(event);
      } catch (error) {
        console.warn('midimessage', error);
      }
      for (const listener of this.listeners) {
        try {
          listener(event);
        } catch (error) {
          console.warn('midimessage', error);
        }
      }
    }

    open() {
      if (this.type === 'input') midiState.input = this.id;
      else midiState.output = this.id;
      if (midiState.input) call('midiOpen', midiState.input, midiState.output);
      this.connection = 'open';
      return Promise.resolve(this);
    }

    close() {
      this.connection = 'closed';
      return Promise.resolve(this);
    }

    send(data, timestamp) {
      const relative = timestamp ? Math.max(0, timestamp - performance.now()) : 0;
      call('midiSend', Array.from(data).join(','), relative);
    }

    clear() { if (this.type === 'output') call('midiClear'); }
  }

  function refreshMidi(raw) {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const inputs = new Map();
    const outputs = new Map();
    for (const device of parsed.inputs || []) {
      const port = midiPorts.get(device.id) || new MidiPort(device.id, device.name, 'input');
      port.name = device.name;
      port.state = 'connected';
      inputs.set(device.id, port);
      midiPorts.set(device.id, port);
    }
    for (const device of parsed.outputs || []) {
      const key = `${device.id}:out`;
      const port = midiPorts.get(key) || new MidiPort(key, device.name, 'output');
      port.nativeId = device.id;
      port.name = device.name;
      port.state = 'connected';
      outputs.set(key, port);
      midiPorts.set(key, port);
    }
    for (const [id, port] of midiPorts) {
      if (!inputs.has(id) && !outputs.has(id)) {
        port.state = 'disconnected';
        midiPorts.delete(id);
      }
    }
    access.inputs = inputs;
    access.outputs = outputs;
    if (typeof access.onstatechange === 'function') {
      try {
        access.onstatechange({ port: inputs.values().next().value || outputs.values().next().value });
      } catch (error) {
        console.warn('midistatechange', error);
      }
    }
  }

  navigator.requestMIDIAccess = () => {
    refreshMidi(call('midiDevices'));
    return Promise.resolve(access);
  };

  // Output ports are keyed `<nativeId>:out` so openings stay unambiguous.
  const openInput = MidiPort.prototype.open;
  MidiPort.prototype.open = function open() {
    if (this.type === 'output') {
      midiState.output = this.nativeId;
      if (midiState.input) call('midiOpen', midiState.input, midiState.output);
      this.connection = 'open';
      return Promise.resolve(this);
    }
    return openInput.call(this);
  };

  MidiPort.prototype.send = function send(data, timestamp) {
    const relative = timestamp ? Math.max(0, timestamp - performance.now()) : 0;
    call('midiSend', Array.from(data).join(','), relative);
  };

  // ---------- audio devices ----------
  const audioInputs = () => parse('audioInputs');
  const audioOutputs = () => parse('audioOutputs');
  if (!navigator.mediaDevices) navigator.mediaDevices = {};
  navigator.mediaDevices.enumerateDevices = async () => {
    const inputs = audioInputs().map(device => ({
      deviceId: device.id,
      groupId: 'android',
      kind: 'audioinput',
      label: device.label
    }));
    const outputs = audioOutputs().map(device => ({
      deviceId: device.id,
      groupId: 'android',
      kind: 'audiooutput',
      label: device.label
    }));
    return [...inputs, { deviceId: 'default', groupId: 'android', kind: 'audioinput', label: 'Entrée par défaut' }, ...outputs];
  };
  navigator.mediaDevices.getUserMedia = async () => {
    throw new Error('Le microphone est exclu : la capture passe par le piano USB.');
  };

  /**
   * One rule for both editions: only an identified USB piano input, never a microphone and
   * never a silent choice between several candidates.
   */
  const pickInput = current => {
    const candidates = audioInputs().filter(device => device.usb && !device.microphone);
    if (current && candidates.some(device => device.id === current)) return current;
    const yamaha = candidates.filter(device => device.yamaha);
    if (yamaha.length === 1) return yamaha[0].id;
    const usb = candidates.filter(device => /usb/i.test(device.label));
    return usb.length === 1 ? usb[0].id : '';
  };

  window.PianoAudio = {
    inputs: audioInputs,
    outputs: audioOutputs,
    pickInput,
    capabilities: () => parse('capabilities')
  };

  // ---------- native live engine ----------
  const dbToLinear = db => (db <= -90 ? 0 : Math.min(1, Math.pow(10, db / 20)));

  class NativeLive {
    constructor(report = () => {}) {
      this.report = report;
      this.active = false;
      this.opening = false;
      this.enabled = false;
      this.scanning = false;
      this.verified = false;
      this.last = { rms: 0 };
      this.outputLabel = '';
      this.ambientSource = null;
      this.ambienceKind = 'off';
      this.ambienceLevel = 0;
      this.mode = 'natural';
      this.c = { state: 'suspended', currentTime: 0, resume: async () => {}, close: async () => {} };
      this.stream = { getAudioTracks: () => [{ muted: false, stop() {} }] };
    }

    async open(id, sink = '') {
      this.opening = true;
      try {
        const info = JSON.parse(call('start', String(id), String(sink || '')));
        this.active = true;
        this.opening = false;
        this.outputLabel = info.output || 'Sortie système';
        this.inputLabel = info.input;
        if (this.params) call('setParams', JSON.stringify(this.params));
        this.c = { state: 'running', currentTime: 0, resume: async () => {}, close: async () => {} };
        this.report(`Capture USB · ${info.input} · ${info.rate} Hz · tampons ~${Math.round(info.latency)} ms`);
        return info;
      } catch (error) {
        this.opening = false;
        this.active = false;
        throw error;
      }
    }

    async close() {
      try {
        call('stop');
      } finally {
        this.active = false;
        this.enabled = false;
        this.verified = false;
        this.c = { state: 'closed', currentTime: 0, resume: async () => {}, close: async () => {} };
      }
    }

    setParams(params) {
      this.params = params;
      if (this.active) call('setParams', JSON.stringify(params));
    }

    setMode(mode) {
      this.mode = mode;
    }

    setAmbience(_buffer, level) {
      this.ambienceLevel = level;
      if (this.active) call('setAmbience', this.ambienceKind, level);
    }

    setAmbienceKind(kind, level) {
      this.ambienceKind = kind === 'custom' ? 'off' : kind || 'off';
      this.ambienceLevel = level;
      if (this.active) call('setAmbience', this.ambienceKind, level);
    }

    get ambientActive() {
      return this.active && this.ambienceKind !== 'off' && this.ambienceLevel > 0;
    }

    note(data, mechanics = true) {
      if (!this.active || !mechanics) return;
      if ([0x80, 0x90, 0xb0].includes(data[0] & 0xf0)) call('note', Array.from(data).join(','));
    }

    mute() {
      call('mute');
      this.enabled = false;
      this.verified = false;
    }

    async scan() {
      if (!this.active) throw new Error('Capture USB non démarrée.');
      this.scanning = true;
      this.verified = false;
      try {
        if (!call('scan')) throw new Error('Analyse audio déjà en cours.');
        const deadline = performance.now() + 5000;
        let state = { done: false };
        do {
          await sleep(80);
          state = JSON.parse(call('scanState'));
        } while (!state.done && performance.now() < deadline);
        if (!state.done) throw new Error('Analyse audio sans réponse du moteur.');
        if (state.sustained) {
          throw new Error('Retour audio bouclé détecté (' + Math.round(state.returnDb) + ' dBFS) : coupe Audio Loopback sur le piano.');
        }
        return { stereo: '48 kHz stéréo', rate: state.rate, returnDb: state.returnDb };
      } finally {
        this.scanning = false;
      }
    }

    async awaitFreshSignal() {
      if (!call('freshSignal', 4000)) {
        throw new Error('Aucun signal capté. Vérifie Audio Loopback OFF et le volume du piano.');
      }
    }

    enable() {
      const ok = call('enable');
      this.enabled = ok;
      this.verified = ok;
      return ok;
    }

    meter() {
      if (!this.active) return { input: 0, output: 0, rms: 0 };
      const reading = JSON.parse(call('meter'));
      if (!reading.running) { this.active = false; this.enabled = false; this.verified = false; }
      this.last = { rms: dbToLinear(reading.rms) };
      return { input: dbToLinear(reading.rms), output: dbToLinear(reading.out), rms: this.last.rms };
    }

    ambienceMeter() {
      return this.ambientActive ? 0.002 : 0;
    }

    startAmbience() {}
    pauseAmbience() {}
    resumeAmbience() {}
    stopAmbience() {}

    startRecording() {
      if (!this.active) return false;
      return call('startRecording');
    }

    async stopRecording() {
      const path = call('stopRecording');
      return decodeRecording(path);
    }
  }

  const decodeRecording = async path => {
    if (!path) throw new Error('Capture PCM indisponible.');
    const name = path.split(/[\\/]/).pop();
    const url = `https://appassets.androidplatform.net/native/${encodeURIComponent(name)}`;
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Capture introuvable (' + response.status + ').');
    const data = await response.arrayBuffer();
    const context = new AudioContext();
    try {
      return await context.decodeAudioData(data);
    } finally {
      await context.close().catch(() => {});
    }
  };

  /**
   * Replays a take through the piano and records the USB return natively, exactly like the
   * WebAudio path does on the web. Returns { promise, cancel }.
   */
  window.PianoCapture = (events, out, options = {}) => {
    const total = Math.min(320_000, (events.at(-1)?.t || 0) + 3_300);
    let cancelled = false;
    let timer = 0;
    let queue = 0;
    let rejectPending;
    const panic = () => {
      const channels = new Set(events.map(event => event.d[0] & 15));
      for (const channel of channels) {
        for (const controller of [64, 66, 67, 123, 120]) {
          try {
            out.send([176 + channel, controller, 0]);
          } catch {}
        }
      }
      if (options.nativeTake) {
        try {
          out.send([176 | options.nativeTake.channel, 74, 64]);
        } catch {}
      }
    };
    const cancel = () => {
      if (cancelled) return;
      cancelled = true;
      clearInterval(queue);
      clearTimeout(timer);
      rejectPending?.(new Error('Rendu annulé.'));
      try { out.clear(); } catch {}
      panic();
      try {
        call('stopCapture');
      } catch {}
    };
    const promise = (async () => {
      if (!options.inputId) throw new Error('Entrée USB requise pour le rendu.');
      call('start', String(options.inputId), String(options.outputId || ''));
      const base = performance.now() + 350;
      try {
        if (!call('startCapture', Math.round(total + 700))) throw new Error('Capture native impossible.');
        if (options.nativeTake) {
          for (const data of options.voice(options.nativeTake.voice, options.nativeTake.channel)) out.send(data);
          const state = options.settings(options.nativeTake.params);
          out.send([176 | options.nativeTake.channel, 74, state.brightness]);
          out.send([176 | options.nativeTake.channel, 67, state.soft]);
        }
        let cursor = 0;
        await new Promise((resolve, reject) => {
          rejectPending = reject;
          queue = setInterval(() => {
            if (cancelled) return reject(new Error('Rendu annulé.'));
            try {
              const horizon = performance.now() + 100;
              while (cursor < events.length && base + events[cursor].t <= horizon) {
                const event = events[cursor++];
                if (event.d[0] >= 128 && event.d[0] < 240) out.send(event.d, Math.max(performance.now(), base + event.t));
              }
              if (cursor === events.length) clearInterval(queue);
            } catch (error) {
              reject(error);
            }
          }, 25);
          timer = setTimeout(resolve, total + 700);
        });
        if (cancelled) throw new Error('Rendu annulé.');
        return await decodeRecording(call('stopCapture'));
      } finally {
        clearInterval(queue);
        clearTimeout(timer);
        rejectPending = null;
        try { out.clear(); } catch {}
        panic();
        try { call('stopCapture'); } finally { call('stop'); }
      }
    })();
    return { promise, cancel };
  };

  window.NativeLive = NativeLive;
  window.PianoNativeEvents = { add: listener => listeners.add(listener), remove: listener => listeners.delete(listener) };
})();
