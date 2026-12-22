import {PianoMatter} from './matter.js';
import {wetSpace, virtualMics, fxLevels, ambienceGain, delayTaps, vinylGrain, vinylTick} from './spatial.js';
// Native instrument, wet-only USB return, separately gated MIDI-triggered mechanics.
const wait = ms => new Promise(r => setTimeout(r, ms));
export async function resumeAudio(c){
  if(c.state==='running')return;
  let timer;
  try{
    await Promise.race([c.resume(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('Audio bloqué par le navigateur. Touche de nouveau le bouton audio.')),1800);})]);
    if(c.state!=='running')throw Error('Contexte audio suspendu.');
  }finally{clearTimeout(timer);}
}
const DEFAULTS = {wet: .2, wetCut: 6000, lowShelf: 0, air: 0, seconds: 2, intensity: 1, width: 1, spread: 50, matter: {}};

export function makeImpulse(c, seconds = 2.2) {
  const n = Math.floor(c.sampleRate * seconds), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    let seed = 1234567 + ch * 937, lp = 0;
    const a = b.getChannelData(ch);
    for (let i = Math.floor(c.sampleRate * .025); i < n; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      lp = .58 * lp + .42 * (seed / 2147483648);
      a[i] = lp * Math.exp(-6.9 * i / n);
    }
    // Explicit, sample-rate independent energy; no hidden Convolver normalization.
    let energy=0;for(const x of a)energy+=x*x;
    const gain=.72/Math.sqrt(Math.max(energy,1e-12));
    for(let i=0;i<n;i++)a[i]*=gain;
    for (const [ms, amp] of [[35, .26], [57, .18], [89, .13], [127, .09]]) {
      const i = Math.round(c.sampleRate * (ms + ch * 11) / 1000);
      if (i < n) a[i] += amp * (ch === 0 ? 1 : .85);
    }
  }
  return b;
}

export class MasterLive {
  constructor(report) {
    this.report = report;
    this.active = false;
    this.verified = false;
    this.enabled = false;
    this.mode = 'natural';
    this.params = null;
    this.notes = [];
    this.generation = 0;
    this.recording = false;
  }

  setParams(params) {
    this.params = params;
    if (this.active) this.applyParams();
  }

  applyParams() {
    const c = this.c, p = this.params;
    if (!c || !this.active || !p) return;
    const t = c.currentTime;
    if (this.bass) this.bass.gain.setTargetAtTime(p.lowShelf * .7, t, .1);
    if (this.air) this.air.gain.setTargetAtTime(p.air * .6, t, .1);
    this.mics?.update(p);
    this.matter?.setParams(p);
    if(this.delay)this.delay.update(p.delayTime||.375);
    this.adapt();
    if (this.verb && Math.abs((this.irSeconds || 0) - p.seconds) > .12 && !this.irTimer) {
      this.irTimer = setTimeout(() => {
        this.irTimer = null;
        if (!this.active || !this.verb) return;
        const latest=this.params||p;
        this.verb.buffer = makeImpulse(this.c, latest.seconds);
        this.irSeconds = latest.seconds;
      }, 260);
    }
  }

  async open(id, sink, context=null) {
    if (!id) throw Error('Choisir explicitement l’entrée USB du piano.');
    if (this.active || this.opening) throw Error('Audio déjà ouvert.');
    this.opening = true;
    this.verified = false;
    this.enabled = false;
    this.stats = [];
    this.feedbackFrames = 0; this.lastNoteAt = 0; this.last = null;
    this.signal = 0;
    this.distinct = false;
    const g = ++this.generation, p = this.params || DEFAULTS;
    try {
      const c = this.c = context||new AudioContext({latencyHint: 'interactive'});
      await resumeAudio(c);
      if (sink) {
        if (!c.setSinkId) throw Error('Sélection de sortie audio indisponible.');
        await c.setSinkId(sink);
      }
      const stream = await navigator.mediaDevices.getUserMedia({audio: {deviceId: {exact: id}, channelCount: {ideal: 2}, echoCancellation: false, noiseSuppression: false, autoGainControl: false}, video: false});
      if (g !== this.generation) { stream.getTracks().forEach(t => t.stop()); throw Error('Connexion annulée.'); }
      this.stream = stream;
      const track = stream.getAudioTracks()[0], settings = track.getSettings();
      if (settings.deviceId !== id || settings.echoCancellation === true || settings.noiseSuppression === true || settings.autoGainControl === true) throw Error('Source USB ou traitement micro non conforme.');
      await c.audioWorklet.addModule('./live-pcm.js');
      if (g !== this.generation) throw Error('Connexion annulée.');
      this.node = new AudioWorkletNode(c, 'piano-live-pcm', {numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCountMode: 'max'});
      this.src = c.createMediaStreamSource(stream);
      this.src.connect(this.node);
      // The only route to destination is a fully wet impulse response, widened by virtual mics.
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 100;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = p.wetCut;
      this.bass = c.createBiquadFilter(); this.bass.type = 'lowshelf'; this.bass.frequency.value = 180; this.bass.gain.value = p.lowShelf * .7;
      this.air = c.createBiquadFilter(); this.air.type = 'highshelf'; this.air.frequency.value = 6500; this.air.gain.value = p.air * .6;
      const verb = c.createConvolver(); verb.normalize=false; verb.buffer = makeImpulse(c, p.seconds);
      this.irSeconds = p.seconds;
      this.wet = c.createGain(); this.wet.gain.value = 0;
      // Gain staging: wet and finite delay reach a shared limiter AFTER their faders.
      // No direct source -> destination connection. The final gate is fail-closed.
      const limiter = c.createDynamicsCompressor();
      limiter.threshold.value = -9; limiter.ratio.value = 8; limiter.knee.value = 6; limiter.attack.value = .003; limiter.release.value = .15;
      this.returnGate=c.createGain();this.returnGate.gain.value=0;
      const ceiling=c.createWaveShaper();const curve=new Float32Array(4097);
      for(let i=0;i<curve.length;i++){const x=2*i/(curve.length-1)-1,a=Math.abs(x);curve[i]=Math.sign(x)*(a<=.78?a:.78+.14*Math.tanh((a-.78)/.14));}
      ceiling.curve=curve;
      limiter.connect(ceiling).connect(this.returnGate).connect(c.destination);
      this.outputMeters=[c.createAnalyser(),c.createAnalyser()];
      const meterSplit=c.createChannelSplitter(2);this.returnGate.connect(meterSplit);
      this.meterData=new Float32Array(1024);
      this.outputMeters.forEach((meter,i)=>{meter.fftSize=1024;meterSplit.connect(meter,i);});
      this.mics = virtualMics(c, p);
      this.node.connect(hp).connect(this.lp).connect(this.bass).connect(this.air).connect(verb);
      this.verb = verb; this.limiter = limiter;
      wetSpace(c, verb, this.mics.input, this.mode);
      this.mics.output.connect(this.wet).connect(limiter);
      this.delayGate=c.createGain();this.delayGate.gain.value=0;
      this.delay=delayTaps(c,this.node,this.delayGate,p.delayTime||.375);
      this.delayGate.connect(limiter);
      this.vinylGate=c.createGain();this.vinylGate.gain.value=0;this.vinylGate.connect(limiter);
      this.vinylBuffer=null;this.vinylNext=0;
      this.matterGain = c.createGain(); this.matterGain.gain.value = 0; this.matterGain.connect(limiter);
      this.ambientGain = c.createGain(); this.ambientGain.gain.value=0;
      const ambientHP=c.createBiquadFilter(); ambientHP.type='highpass'; ambientHP.frequency.value=85;
      this.ambientGain.connect(ambientHP).connect(limiter);
      this.matter = new PianoMatter(c, this.matterGain, p);
      void this.matter.prepare().catch(() => {});
      this.node.port.onmessage = ({data}) => this.message(data);
      this.node.onprocessorerror = () => this.fail('Processeur audio interrompu. MIDI seul.');
      track.onended = () => this.fail('Entrée USB déconnectée. MIDI seul.');
      track.onmute = () => this.fail('Entrée USB interrompue. MIDI seul.');
      c.onstatechange = () => { if (this.active && c.state !== 'running') this.fail('Audio suspendu. MIDI seul.'); };
      this.active = true;
      this.timer = setInterval(() => this.adapt(), 200);
      this.report('Audio USB ouvert · jouer quelques notes pour vérifier la source.');
    } catch (e) {
      if (g === this.generation) await this.close();
      throw e;
    } finally {
      this.opening = false;
    }
  }

  message(data) {
    if (data.stats) {
      const s = data.stats;
      this.last = s;
      this.lastStatsAt = performance.now();
      this.signal = Math.max(this.signal, s.rms);
      if (s.rms > .003 && s.channels >= 2 && s.diff > .015) this.distinct = true;
      this.stats.push(s);
      if (this.stats.length > 80) this.stats.shift();
      // Sustained loud input after the player's notes cease is a conservative fault.
      const idle=performance.now()-(this.lastNoteAt||0)>2400;
      this.feedbackFrames=this.enabled&&idle&&s.rms>.12?this.feedbackFrames+1:0;
      if (this.enabled && (s.peak > .92 || this.feedbackFrames>=8)) {
        if(this.recording)this.captureInvalid=true;
        this.mute();
        this.verified = false;
        this.report('Retour coupé : niveau d’entrée excessif. Refaire le test.');
      }
    }
    if (data.l && this.recording) {
      this.frames += data.l.length;
      if (this.frames > this.c.sampleRate * 302) { this.fail('Limite de capture atteinte. MIDI conservé.'); return; }
      this.chunks.push([data.l, data.r]);
    }
    if (data.done && this.finish) { const f = this.finish; this.finish = null; f(); }
  }

  async scan() {
    if (!this.active || this.recording || this.scanning) throw Error('Audio indisponible pour le test.');
    if (this.signal < .001) throw Error('Jouer quelques notes : aucun signal du piano détecté.');
    this.scanning = true;
    this.mute();
    this.verified = false;
    const c = this.c, g = this.generation;
    try {
      this.stats = [];
      await wait(300);
      const baseline = this.stats.reduce((m, s) => Math.max(m, s.tone), 0);
      const baselineRms=this.stats.reduce((m,s)=>Math.max(m,s.rms),0);
      if (baseline > .0015 || baselineRms > .003) throw Error('Entrée trop bruyante. Ne pas jouer pendant le test.');
      this.stats = [];
      const osc = c.createOscillator(), gain = c.createGain();
      osc.frequency.value = 997;
      gain.gain.value = 0;
      osc.connect(gain).connect(c.destination);
      const t = c.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(.025, t + .04);
      gain.gain.setValueAtTime(.025, t + .34);
      gain.gain.linearRampToValueAtTime(0, t + .38);
      osc.start(t);
      osc.stop(t + .4);
      await wait(1400);
      if (!this.active || g !== this.generation) throw Error('Test interrompu.');
      const returned = this.stats.reduce((m, s) => Math.max(m, s.tone), 0);
      if (this.stats.length < 8 || returned > Math.max(.0008, baseline * 3) || this.stats.some(s=>s.rms>Math.max(.004,baselineRms*3))) throw Error('Retour détecté ou test invalide. Loopback OFF obligatoire.');
      this.verified = true;
      return {stereo: this.distinct ? 'stéréo distincte constatée' : 'mono ou stéréo non confirmée', rate: c.sampleRate, latency: c.baseLatency};
    } finally {
      this.scanning = false;
    }
  }

  note(d,mechanics=true) {
    if (!this.enabled || !this.verified || !this.active) return;
    if ((d[0] & 240) === 144 && d[2] > 0) {this.lastNoteAt=performance.now();this.notes.push({t:this.lastNoteAt,v:d[2],n:d[1]});}
    if(mechanics)this.matter?.trigger([d[0]&240,d[1],d[2]], this.c.currentTime + .004, this.params || DEFAULTS);
  }

  adapt() {
    if (!this.enabled || !this.verified || !this.active) return;
    if (performance.now() - (this.lastStatsAt || 0) > 500) {
      this.mute();
      this.verified = false;
      this.report('Analyse audio interrompue. Retour coupé.');
      return;
    }
    const p = this.params || DEFAULTS, t = performance.now();
    this.notes = this.notes.filter(n => t - n.t < 1800);
    const density = this.notes.length, level = this.last?.rms || 0;
    const gain = fxLevels(p,density,level,true);
    const now=this.c.currentTime;
    this.delayGate?.gain.setTargetAtTime(gain.delay,now,.08);
    if(this.vinylGate){
      this.vinylGate.gain.setTargetAtTime((p.vinyl||0)*p.intensity/(1+density*.12+level*6),now,.07);
      if(p.vinyl>0&&p.intensity>0){
        if(!this.vinylNext)this.vinylNext=now+2.7;
        if(now+.2>=this.vinylNext){this.vinylBuffer??=vinylGrain(this.c);vinylTick(this.c,this.vinylBuffer,this.vinylGate,Math.max(now,this.vinylNext),1);this.vinylNext=now+3.5+Math.random()*4;}
      }else this.vinylNext=0;
    }
    this.ambientGain?.gain.setTargetAtTime(ambienceGain(this.ambienceLevel*p.intensity,density,level),this.c.currentTime,.25);
    if (this.matterGain) this.matterGain.gain.setTargetAtTime(p.intensity > 0 ? 1 : 0, this.c.currentTime, .03);
    this.wet.gain.setTargetAtTime(gain.wet, this.c.currentTime, .25);
    this.lp.frequency.setTargetAtTime(p.wetCut - Math.min(p.wetCut * .35, density * 120), this.c.currentTime, .3);
  }

  setMode(mode) {
    if (this.active || this.opening) throw Error('Couper l’audio avant de changer de mode.');
    if (mode!=='natural') throw Error('Mode invalide.');
    this.mode = mode;
  }

  async awaitFreshSignal(){
    const generation=this.generation,start=performance.now();
    // A native confirm dialog can suspend main-thread messages. Wait for new
    // measurements rather than bypassing the watchdog or reporting false success.
    for(let i=0;i<15;i++){
      await wait(80);
      if(!this.active||!this.verified||generation!==this.generation)throw Error('Test interrompu.');
      if(performance.now()-start>=120&&this.lastStatsAt>start&&performance.now()-this.lastStatsAt<250)return;
    }
    throw Error('Aucune mesure USB fraîche après confirmation.');
  }
  enable() {
    if (!this.active || !this.verified || this.scanning) throw Error('Test anti-boucle requis.');
    this.enabled = true;
    this.returnGate?.gain.setTargetAtTime(1,this.c.currentTime,.12);
    this.startAmbience();
    this.adapt();
  }

  setAmbience(buffer,level) {
    if(buffer!==this.ambience){this.stopAmbience();this.ambience=buffer; if(this.enabled)this.startAmbience();}
    this.ambienceLevel=level;
    this.adapt();
  }

  startAmbience(){
    if(!this.enabled||!this.verified||!this.ambience||!this.ambientGain||this.ambientSource)return;
    const src=this.c.createBufferSource();src.buffer=this.ambience;src.loop=true;
    src.connect(this.ambientGain);src.start();this.ambientSource=src;
  }

  stopAmbience(){
    if(this.ambientSource){try{this.ambientSource.stop();}catch{}this.ambientSource.disconnect();this.ambientSource=null;}
  }

  meter(){
    let out=0;
    for(const a of this.outputMeters||[]){
      a.getFloatTimeDomainData(this.meterData);
      let energy=0;for(const x of this.meterData)energy+=x*x;
      out=Math.max(out,Math.sqrt(energy/this.meterData.length));
    }
    const input=this.last?.rms||0;
    return {input,output:this.enabled?out:0};
  }

  mute() {
    this.enabled = false;
    if(this.returnGate){this.returnGate.gain.cancelScheduledValues(this.c.currentTime);this.returnGate.gain.value=0;}
    for(const g of [this.delayGate,this.vinylGate])if(g){g.gain.cancelScheduledValues(this.c.currentTime);g.gain.value=0;}
    this.vinylNext=0;
    this.matter?.stop();
    this.stopAmbience();
    if(this.ambientGain){this.ambientGain.gain.cancelScheduledValues(this.c.currentTime);this.ambientGain.gain.value=0;}
    if (this.matterGain) {
      this.matterGain.gain.cancelScheduledValues(this.c.currentTime);
      this.matterGain.gain.setTargetAtTime(0, this.c.currentTime, .005);
    }
    if (this.wet) {
      this.wet.gain.cancelScheduledValues(this.c.currentTime);
      this.wet.gain.setTargetAtTime(0, this.c.currentTime, .008);
    }
  }

  startRecording() {
    if (!this.active || this.scanning || this.recording) return false;
    this.chunks = [];
    this.frames = 0;
    this.recording = true;
    this.captureInvalid=false;
    this.node.port.postMessage('start');
    return true;
  }

  async stopRecording() {
    if (!this.recording) return null;
    const c = this.c;
    try {
      await new Promise((ok, no) => {
        const timeout = setTimeout(() => { this.finish = null; no(Error('Capture PCM incomplète.')); }, 1500);
        this.finish = () => { clearTimeout(timeout); ok(); };
        this.node.port.postMessage('stop');
      });
      if(this.captureInvalid)throw Error('Capture USB suspecte : MIDI conservé pour une relecture sans retour.');
      if (!this.frames || !this.active) throw Error('Capture PCM vide ou interrompue.');
      const b = c.createBuffer(2, this.frames, c.sampleRate);
      let i = 0;
      for (const [l, r] of this.chunks) {
        b.getChannelData(0).set(l, i);
        b.getChannelData(1).set(r, i);
        i += l.length;
      }
      return b;
    } finally {
      this.recording = false;
      this.chunks = [];
      this.frames = 0;
    }
  }

  fail(msg) {
    this.close();
    this.report(msg);
  }

  async close() {
    ++this.generation;
    this.mute();
    this.active = false;
    this.verified = false;
    this.recording = false;
    this.chunks = [];
    this.frames = 0;
    clearInterval(this.timer);
    clearTimeout(this.irTimer);
    this.irTimer = null;
    this.node?.disconnect();
    this.src?.disconnect();
    this.stream?.getTracks().forEach(t => { t.onended = t.onmute = null; t.stop(); });
    const c = this.c;
    this.matter = null;
    this.matterGain = null;
    this.returnGate=null;this.outputMeters=null;this.meterData=null;this.outputLabel=null;
    this.delay=null;this.delayGate=null;this.vinylGate=null;this.vinylBuffer=null;
    this.ambientGain=null;
    this.mics = null;
    this.c = null;
    this.wet = null;
    this.verb = null;
    this.limiter = null;
    this.node = null;
    this.src = null;
    this.stream = null;
    if (c && c.state !== 'closed') await c.close().catch(() => {});
  }
}


// Output-only texture bus. It never requests an audio input, so it cannot
// create a USB feedback loop. Kept mutually exclusive with MasterLive.
export class TextureLive {
  constructor(report=()=>{}){
    this.report=report;this.active=false;this.opening=false;this.generation=0;
    this.params=DEFAULTS;this.level=.2;this.notes=[];
  }
  async open(sink=''){
    if(this.active||this.opening)throw Error('Sortie audio déjà ouverte.');
    this.opening=true;const g=++this.generation;
    try{
      const c=this.c=new AudioContext({latencyHint:'interactive'});
      await resumeAudio(c);
      if(sink){if(!c.setSinkId)throw Error('Sélection de sortie indisponible.');await c.setSinkId(sink);}
      if(g!==this.generation||c.state!=='running')throw Error('Sortie audio non disponible.');
      this.bus=c.createGain();this.bus.gain.value=.85;
      const limit=c.createDynamicsCompressor();limit.threshold.value=-12;limit.ratio.value=5;limit.attack.value=.005;
      this.bus.connect(limit).connect(c.destination);
      this.gain=c.createGain();this.gain.gain.value=0;
      const hp=c.createBiquadFilter();hp.type='highpass';hp.frequency.value=85;
      this.gain.connect(hp).connect(this.bus);
      this.vinyl=c.createGain();this.vinyl.gain.value=0;this.vinyl.connect(this.bus);
      this.matter=new PianoMatter(c,this.bus,this.params);
      void this.matter.prepare().catch(()=>{});
      this.active=true;this.notes=[];this.next=0;
      c.onstatechange=()=>{if(this.active&&c.state!=='running'){void this.close();this.report('Sortie audio interrompue.');}};
      this.timer=setInterval(()=>this.adapt(),150);this.startLoop();this.adapt();
    }catch(e){if(g===this.generation)await this.close();throw e;}
    finally{this.opening=false;}
  }
  set(p,buffer,level){
    this.params=p;
    this.level=level;
    this.matter?.setParams(p);
    if(this.buffer!==buffer){this.stopLoop();this.buffer=buffer;this.startLoop();}
    this.adapt();
  }
  startLoop(){
    if(!this.active||!this.buffer||this.loop)return;
    const source=this.c.createBufferSource();source.buffer=this.buffer;source.loop=true;
    source.connect(this.gain);source.start();this.loop=source;
  }
  stopLoop(){
    if(this.loop){try{this.loop.stop();this.loop.disconnect();}catch{}this.loop=null;}
  }
  note(d){
    if(!this.active)return;
    if((d[0]&240)===144&&d[2])this.notes.push(performance.now());
    this.matter?.trigger([d[0]&240,d[1],d[2]],this.c.currentTime+.004,this.params);
  }
  adapt(){
    if(!this.active)return;
    const p=this.params,t=this.c.currentTime,now=performance.now();
    this.notes=this.notes.filter(n=>now-n<1800);
    this.gain.gain.setTargetAtTime(ambienceGain(this.level*p.intensity,this.notes.length),t,.18);
    this.vinyl.gain.setTargetAtTime((p.vinyl||0)*p.intensity/(1+.12*this.notes.length),t,.06);
    if(p.vinyl>0&&p.intensity>0){
      if(!this.next)this.next=t+1.3;
      if(t+.18>=this.next){this.grain??=vinylGrain(this.c);vinylTick(this.c,this.grain,this.vinyl,Math.max(t,this.next),1);this.next=t+3.5+Math.random()*4;}
    }else this.next=0;
  }
  probe(){
    if(!this.active)throw Error('Sortie audio fermée.');
    const c=this.c,t=c.currentTime+.03;
    // Brief, low-amplitude independent check; no signal from any USB input.
    for(const [i,hz] of [440,660].entries()){
      const o=c.createOscillator(),g=c.createGain(),start=t+i*.29;
      o.frequency.value=hz;g.gain.setValueAtTime(0,start);
      g.gain.linearRampToValueAtTime(.05,start+.03);
      g.gain.setValueAtTime(.05,start+.16);g.gain.linearRampToValueAtTime(0,start+.23);
      o.connect(g).connect(this.bus);o.start(start);o.stop(start+.25);
    }
  }
  async close(){
    ++this.generation;this.active=false;clearInterval(this.timer);
    this.stopLoop();this.matter?.stop();
    if(this.bus){this.bus.gain.cancelScheduledValues(this.c.currentTime);this.bus.gain.value=0;}
    const c=this.c;this.c=null;this.bus=this.gain=this.vinyl=this.matter=this.grain=null;
    this.notes=[];if(c&&c.state!=='closed')await c.close().catch(()=>{});
  }
}
