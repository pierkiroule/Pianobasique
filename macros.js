import {accept, engineState, feltControls, PASS_CCS, PEDAL_CCS, split14, VELOCITY_PREFIX, velocity, velocity14} from './lutherie.js';

// Seven macros -> one coherent acoustic state. Audio only: no voice change, no extra instrument.
export const MACROS = [
  {id: 'felt', name: 'Feutre', hint: 'Attaque douce, aigus adoucis'},
  {id: 'touch', name: 'Toucher', hint: 'Courbe de vélocité, indépendante du feutre · Yamaha'},
  {id: 'warmth', name: 'Chaleur', hint: 'Basses rondes, harmoniques riches'},
  {id: 'mechanics', name: 'Mécaniques', hint: 'Relâchements et pédale réels · niveau discret'},
  {id: 'resonance', name: 'Résonance', hint: 'Vibrations prolongées'},
  {id: 'space', name: 'Relief stéréo', hint: 'Largeur naturelle des réflexions, sans déphasage artificiel'},
  {id: 'intensity', name: 'Intensité', hint: 'Original / augmentation acoustique'}
];
export const DEFAULT_MACROS = {felt: 50, touch: 35, warmth: 50, mechanics: 0, resonance: 40, space: 50, intensity: 100};
export const NEUTRAL_MACROS = {felt: 0, touch: 0, warmth: 0, mechanics: 0, resonance: 0, space: 0, intensity: 100};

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
  const cutoff = clamp(15000 * (1 - .38 * f) * (1 + .12 * w), 7800, 16000);
  const damping = clamp(6800 - 3600 * f + 1300 * w, 1800, 9000);
  return {
    macros: v,
    intensity: i,
    cutoff,
    wetCut: Math.min(cutoff, damping),
    lowShelf: (.25 + 4.4 * w + .9 * r) * i,
    presence: (1.8 * w - 2.6 * f) * i,
    air: (1.2 * w - 4.5 * f) * i,
    wet: (0.10 + 0.30 * r + 0.10 * s) * i,
    seconds: 1.1 + 2.0 * r + 0.4 * s,
    room: 0.45 + 0.55 * r,
    width: 1 + .25 * s,
    spread: 16 + 44 * s,
    matter: {release: .12 * m * i, pedal: .09 * m * i},
    limiter: -18 - 2 * i,
    reverbCC: Math.round(127 * Math.min(1, .12 + .88 * r) * i),
    chorusCC: Math.round(127 * Math.min(1, .85 * s) * i),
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


// Yamaha CLP-825, trames éprouvées en live : Bank 108/0 (CFX) ou 108/6
// (Bösendorfer), PC 0, CC74 et CC67. Aucun CC10 ni retour audio.
export function yamahaVoice(voice = 'bosendorfer', ch = 0) {
  if (!['cfx','bosendorfer'].includes(voice) || !Number.isInteger(ch) || ch < 0 || ch > 15 || ch === 9) throw Error('Voix/canal Yamaha invalide.');
  return [[176|ch,0,108],[176|ch,32,voice==='bosendorfer'?6:0],[192|ch,0]];
}
export function nativeSettings(params) {
  const f = clamp(params.macros.felt * params.intensity, 0, 1);
  const controls = feltControls({felt: f}, null);
  return {felt:f, softness:(params.macros.touch??.35)*params.intensity, brightness:controls.brightness, soft:controls.soft};
}
// Kept as the public name used by the view and the offline render; the law itself
// lives in lutherie.js so live and export can never drift apart.
export function nativeVelocity(v, felt, softness = .35) {
  const f=clamp(felt,0,1)*clamp(softness,0,1);
  return velocity(v, {felt:f, touch:softness}, 64, 0);
}
export function nativePerformance(events, config) {
  const ch=config.channel, source=config.source, state=nativeSettings(config.params);
  const engine=engineState(config.params.macros||config.params);
  const out=[];let prefix=null;
  for(const e of events){
    const d=e.d,t=d[0]&240;
    if(!d||(d[0]&15)!==source)continue;
    if(t===144&&d[2]>0){
      if(prefix!==null){
        const [high,low]=split14(velocity(velocity14(prefix,d[2]),engine,d[1],0,0,16383));
        if(high)out.push({t:e.t,d:[176|ch,VELOCITY_PREFIX,high]});
        out.push({t:e.t,d:[144|ch,d[1],low]});
      }else out.push({t:e.t,d:[144|ch,d[1],velocity(d[2],engine,d[1],0)]});
      continue;
    }
    if(t===128||(t===144&&!d[2])){out.push({t:e.t,d:[128|ch,d[1],0]});continue;}
    if(t===176&&d[1]===VELOCITY_PREFIX){prefix=d[2];continue;}
    if(t===176&&PEDAL_CCS.includes(d[1])){out.push({t:e.t,d:[176|ch,d[1],d[1]===67?Math.max(d[2],state.soft):d[2]]});continue;}
    if(t===176&&PASS_CCS.includes(d[1])){out.push({t:e.t,d:[176|ch,d[1],d[2]]});continue;}
    if(t===160||t===224)out.push({t:e.t,d:[t|ch,d[1],d[2]]});
  }
  return out;
}
export class YamahaLive {
  constructor(now=()=>performance.now()){
    this.now=now;this.output=null;this.active=false;this.needsLocalOn=false;this.notes=new Set();this.echo=new Map();this.last=new Map();this.physicalSoft=0;this.engine=null;this.attacks=0;
    this.allowed=new Set([64,66]);this.prefix=null;
  }
  send(data,echo=false){
    if(this.output?.state!=='connected')throw Error('Sortie MIDI Yamaha indisponible.');
    this.output.send(data);
    if(echo){this.echo.set(data.join(','),this.now());if(this.echo.size>256)this.echo.delete(this.echo.keys().next().value);}
  }
  cc(n,v,ch=this.channel,dedup=false){
    const key=ch*128+n;
    if(dedup&&this.last.get(key)===v)return;
    this.send([176|ch,n,v],true);this.last.set(key,v);
  }
  start(out,voice,source,channel,params){
    if(this.active||this.needsLocalOn)throw Error('Rétablis le clavier autonome avant de reconnecter.');
    if(!Number.isInteger(source)||source<0||source>15)throw Error('Canal source invalide.');
    const bank=yamahaVoice(voice,channel);
    this.output=out;this.voice=voice;this.source=source;this.channel=channel;
    this.last.clear();this.echo.clear();this.notes.clear();this.physicalSoft=0;this.attacks=0;
    try{
      bank.forEach(d=>this.send(d));
      this.needsLocalOn=true;this.cc(122,0,0);
      this.active=true;this.set(params);
    }catch(e){this.stop();throw e;}
  }
  /** Controllers proven on this instrument; everything else stays unheard until a scan measures it. */
  allow(list){this.allowed=new Set([64,66,...(list||[])]);return this.allowed;}
  set(params){
    this.state=nativeSettings(params);
    this.engine=engineState(params.macros||params);
    if(!this.active)return;
    // CC74 and CC67 were measured silent on the local path: never sent on assumption.
    if(this.allowed.has(74))this.cc(74,this.state.brightness,this.channel,true);
    if(this.allowed.has(67))this.cc(67,Math.max(this.physicalSoft,this.state.soft),this.channel,true);
  }
  accepts(d){
    if(!this.active||!accept(d,this.source))return false;
    const key=d.join(','),when=this.echo.get(key);
    if(when!==undefined&&this.now()-when<4){this.echo.delete(key);return false;}
    return true;
  }
  receive(d){return this.accepts(d)&&this.play(d);}
  play(d){
    if(!this.active)return false;
    const t=d[0]&240;
    if(t===144&&d[2]>0){
      const engine=this.engine||{felt:this.state.felt,touch:this.state.softness,variation:0};
      const note=d[1], variation=engine.variation, index=this.attacks++;
      // A CC88 prefix pairs with this note: regenerating the 7-bit value alone would throw
      // away the instrument's own resolution, so the pair is shaped and rebuilt as 14 bits.
      if(this.prefix!==null){
        const wide=velocity(velocity14(this.prefix,d[2]),engine,note,variation,index,16383);
        const [high,low]=split14(wide);
        if(high)this.send([176|this.channel,VELOCITY_PREFIX,high],true);
        this.prefix=null;
        this.send([144|this.channel,note,low],true);this.notes.add(note);return true;
      }
      this.send([144|this.channel,note,velocity(d[2],engine,note,variation,index)],true);this.notes.add(note);return true;
    }
    if(t===128||(t===144&&!d[2])){
      if(this.notes.delete(d[1]))this.send([128|this.channel,d[1],0],true);
      return true;
    }
    if(t===176&&PEDAL_CCS.includes(d[1])){
      if(d[1]===67){this.physicalSoft=d[2];if(this.allowed.has(67))this.cc(67,Math.max(d[2],this.state.soft),this.channel,true);}
      else this.cc(d[1],d[2]);
      return true;
    }
    if(t===176&&d[1]===VELOCITY_PREFIX){
      // Held back: it is replayed with its note, once, so the pair can never desynchronise.
      this.prefix=d[2];return true;
    }
    if(t===176&&PASS_CCS.includes(d[1])){
      this.send([176|this.channel,d[1],d[2]],true);return true;
    }
    if(t===160||t===224){
      this.send([t|this.channel,d[1],d[2]],true);return true;
    }
    return false;
  }
  stop(){
    this.active=false;
    const out=this.output, ch=this.channel;
    if(out?.state==='connected'){
      const safe=d=>{try{this.send(d);return true;}catch{return false;}};
      if(this.needsLocalOn){
        for(const n of this.notes)safe([128|ch,n,0]);
        for(const [cc,v] of [[64,0],[66,0],[123,0],[120,0],[74,64],[67,0]])safe([176|ch,cc,v]);
        if(safe([176,122,127]))this.needsLocalOn=false;
      }
    }
    this.notes.clear();this.last.clear();this.echo.clear();this.physicalSoft=0;
    return !this.needsLocalOn;
  }
}


// Particules sensibles: a musical cloud of octave-related notes, not an arpeggiator.
// MIDI-only, preserves every physical note and records the actual generated MIDI events.
export const PARTICLE_MODES = Object.freeze({
  halo:{interval:580,gate:420,offsets:[12,24,-12],color:.82},
  rosee:{interval:390,gate:190,offsets:[24,12,36,-12],color:1},
  remanence:{interval:740,gate:670,offsets:[12,-12,24],color:.72}
});
export class CreativeMidi {
  constructor(emit,{later=setTimeout,cancel=clearTimeout,now=()=>performance.now(),seed=0x65b3a19}={}){
    this.emit=emit;this.later=(fn,ms)=>later(fn,ms);this.cancel=id=>cancel(id);this.now=now;this.seed=seed>>>0;
    this.held=new Map();this.sounding=new Map();this.timers=new Set();
    this.pedals=new Set();this.sustained=new Map();this.pedalParticles=new Set();this.memory=new Map();this.attacks=[];
    this.opts={particles:'off',density:.42,presence:.65,trail:.45,variation:.65,bpm:80,echo:0};
    this.deadline=0;this.particleTimer=null;
  }
  random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296;}
  configure(opts){
    this.opts={...this.opts,...opts};
    if(!PARTICLE_MODES[this.opts.particles]||!this.opts.density||!this.opts.presence)this.stopParticles();
    else if(this.held.size||this.sustained.size)this.begin();
  }
  stopParticles(){
    if(this.particleTimer!=null){this.cancel(this.particleTimer);this.timers.delete(this.particleTimer);this.particleTimer=null;}
    for(const [n,owner] of [...this.sounding])if(owner.particle)this.off(n);
  }
  schedule(fn,ms){
    if(this.timers.size>=128)return;
    const id=this.later(()=>{this.timers.delete(id);fn();},ms);this.timers.add(id);return id;
  }
  off(n){
    const owner=this.sounding.get(n);if(!owner)return;
    this.sounding.delete(n);this.emit([128|owner.ch,n,0],owner.generated);
  }
  attack(ch,n,v,generated=false,gate=0,particle=false){
    if(generated&&(this.sounding.has(n)||this.held.has(n)||this.sustained.has(n)||this.pedalParticles.has(n)))return false;
    if(!generated&&this.sounding.has(n))this.off(n);
    const token={ch,generated,particle};this.sounding.set(n,token);
    if(generated&&this.pedals.size)this.pedalParticles.add(n);
    this.emit([144|ch,n,v],generated);
    if(gate)this.schedule(()=>{if(this.sounding.get(n)===token)this.off(n);},gate);
    return true;
  }
  echo(ch,n,v){
    const a=this.opts.echo;if(!a)return;
    const beat=60000/this.opts.bpm;
    for(let i=1;i<=2;i++)this.schedule(()=>{
      this.attack(ch,n,Math.max(1,Math.round(v*a*.62**(i-1))),true,Math.min(180,beat*.25));
    },beat*.5*i);
  }
  begin(){
    if(this.particleTimer!=null||!PARTICLE_MODES[this.opts.particles]||!this.opts.density||!this.opts.presence)return;
    this.particleTimer=this.schedule(()=>this.tick(),140+this.random()*170);
  }
  tick(){
    this.particleTimer=null;
    const o=this.opts,m=PARTICLE_MODES[o.particles],now=this.now();
    const alive=this.held.size||this.sustained.size;
    if(!m||!o.density||!o.presence||(!alive&&now>=this.deadline)){this.stopParticles();return;}
    const pool=this.held.size?this.held:this.sustained.size?this.sustained:this.memory;
    if(!pool.size)return;
    this.attacks=this.attacks.filter(t=>now-t<1000);
    const pressure=Math.min(1,this.attacks.length/8),tail=alive?1:clamp((this.deadline-now)/Math.max(250,2200*o.trail),0,1);
    const voices=[...this.sounding.values()].filter(x=>x.particle).length;
    // Density is reduced on busy phrases, not increased on fast playing.
    if(voices<3&&(!this.pedals.size||this.pedalParticles.size<10)){
      const keys=[...pool.keys()],n=keys[Math.floor(this.random()*keys.length)],origin=pool.get(n);
      const offsets=m.offsets.slice(),shift=Math.floor(this.random()*offsets.length);
      const pitches=[...offsets.slice(shift),...offsets.slice(0,shift)].map(v=>n+v);
      // Octave class only: never invent discordant notes or retrigger a held key.
      const k=pitches.find(p=>p>=45&&p<=100&&!this.held.has(p)&&!this.soundedOrSustained(p));
      if(k!==undefined){
        const vel=Math.round(origin.v*(.26+.38*o.presence)*m.color*(1-.35*pressure)*(.72+.28*this.random())*(.55+.45*tail));
        const gate=Math.round(m.gate*(.65+.65*o.trail)*(.8+.4*this.random()));
        this.attack(origin.ch,k,Math.max(8,Math.min(65,vel)),true,gate,true);
      }
    }
    const jitter=1+(this.random()*2-1)*.52*o.variation;
    const ms=Math.max(150,m.interval/(.35+1.50*o.density)*(1+.85*pressure)*jitter);
    this.particleTimer=this.schedule(()=>this.tick(),ms);
  }
  soundedOrSustained(n){return this.sounding.has(n)||this.sustained.has(n)||this.pedalParticles.has(n);}
  releaseCloud(){
    if(this.held.size||this.sustained.size)return;
    this.deadline=this.now()+2200*this.opts.trail;
    if(!this.opts.trail)this.stopParticles();
  }
  handle(d){
    const t=d[0]&240,ch=d[0]&15,n=d[1],v=d[2];
    if(t===176){
      this.emit(d,false);
      if(n===64){
        if(v>=64){this.pedals.add(ch);for(const [k,owner] of this.sounding)if(owner.generated&&owner.ch===ch)this.pedalParticles.add(k);}
        else{this.pedals.delete(ch);for(const [k,h] of [...this.sustained])if(h.ch===ch)this.sustained.delete(k);
          if(!this.pedals.size)this.pedalParticles.clear();this.releaseCloud();}
      }
      return;
    }
    if(t===144&&v){
      if(!this.held.size&&!this.sustained.size&&this.now()>=this.deadline)this.memory.clear();
      const h={ch,v};this.held.set(n,h);this.sustained.delete(n);this.memory.set(n,h);
      if(this.memory.size>12)this.memory.delete(this.memory.keys().next().value);
      this.attacks.push(this.now());this.attacks=this.attacks.filter(t=>this.now()-t<1000);
      this.attack(ch,n,v);this.begin();
    }else if(t===128||t===144){
      const held=this.held.get(n);this.held.delete(n);
      if(held&&!this.sounding.get(n)?.generated){
        this.off(n);if(this.pedals.has(ch))this.sustained.set(n,held);this.echo(ch,n,held.v);
      }
      this.releaseCloud();
    }
  }
  reset(){
    for(const id of this.timers)this.cancel(id);this.timers.clear();
    for(const n of [...this.sounding.keys()])this.off(n);
    this.held.clear();this.sustained.clear();this.pedals.clear();this.pedalParticles.clear();this.memory.clear();this.attacks=[];
    this.particleTimer=null;this.deadline=0;
  }
}

// The demo uses the identical engine with a deterministic clock and seed.
export function creativePerformance(events,opts){
  if(!PARTICLE_MODES[opts.particles]&&!opts.echo)return events;
  let now=0,id=0;const queue=new Map(),output=[];
  const fx=new CreativeMidi((d,generated)=>output.push({t:now,d,...(generated?{generated:true}:{})}),{
    now:()=>now,later:(fn,ms)=>{queue.set(++id,{id,fn,t:now+ms});return id;},cancel:i=>queue.delete(i)
  });
  fx.configure(opts);
  function flush(until){
    let iterations=0;
    while(queue.size&&iterations++<20000){
      const next=[...queue.values()].sort((a,b)=>a.t-b.t||a.id-b.id)[0];
      if(next.t>until)break;
      queue.delete(next.id);now=next.t;next.fn();
    }
  }
  for(const e of events){flush(e.t);now=e.t;fx.handle(e.d);}
  flush(now+3500);fx.reset();
  return output;
}
