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
  return {felt:f, softness:(params.macros.touch??.35)*params.intensity, brightness:Math.round(64-48*f), soft:f>=.6?127:0};
}
export function nativeVelocity(v, felt, softness = .35) {
  const f=clamp(felt,0,1)*clamp(softness,0,1);
  return Math.max(1,Math.min(127,Math.round(v*Math.pow(v/127,.3*f+.40*clamp(softness,0,1))*(1-.18*f))));
}
export function nativePerformance(events, config) {
  const ch=config.channel, source=config.source, state=nativeSettings(config.params);
  return events.flatMap(e=>{
    const d=e.d,t=d[0]&240;
    if((d[0]&15)!==source)return [];
    if(t===144&&d[2]>0)return [{t:e.t,d:[144|ch,d[1],nativeVelocity(d[2],state.felt,state.softness)]}];
    if(t===128||(t===144&&!d[2]))return [{t:e.t,d:[128|ch,d[1],0]}];
    if(t===176&&[64,66,67].includes(d[1]))return [{t:e.t,d:[176|ch,d[1],d[1]===67?Math.max(d[2],state.soft):d[2]]}];
    return [];
  });
}
export class YamahaLive {
  constructor(now=()=>performance.now()){
    this.now=now;this.output=null;this.active=false;this.needsLocalOn=false;this.notes=new Set();this.echo=new Map();this.last=new Map();this.physicalSoft=0;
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
    this.last.clear();this.echo.clear();this.notes.clear();this.physicalSoft=0;
    try{
      bank.forEach(d=>this.send(d));
      this.needsLocalOn=true;this.cc(122,0,0);
      this.active=true;this.set(params);
    }catch(e){this.stop();throw e;}
  }
  set(params){
    this.state=nativeSettings(params);
    if(!this.active)return;
    this.cc(74,this.state.brightness,this.channel,true);
    this.cc(67,Math.max(this.physicalSoft,this.state.soft),this.channel,true);
  }
  accepts(d){
    if(!this.active||d.length!==3||d[0]>=240||(d[0]&15)!==this.source)return false;
    const t=d[0]&240,key=d.join(','),when=this.echo.get(key);
    if(when!==undefined&&this.now()-when<4){this.echo.delete(key);return false;}
    return t===144||t===128||(t===176&&[64,66,67].includes(d[1]));
  }
  receive(d){return this.accepts(d)&&this.play(d);}
  play(d){
    if(!this.active)return false;
    const t=d[0]&240;
    if(t===144&&d[2]>0){
      this.send([144|this.channel,d[1],nativeVelocity(d[2],this.state.felt,this.state.softness)],true);this.notes.add(d[1]);return true;
    }
    if(t===128||(t===144&&!d[2])){
      if(this.notes.delete(d[1]))this.send([128|this.channel,d[1],0],true);
      return true;
    }
    if(t===176&&[64,66,67].includes(d[1])){
      if(d[1]===67){this.physicalSoft=d[2];this.cc(67,Math.max(d[2],this.state.soft),this.channel,true);}
      else this.cc(d[1],d[2]);
      return true;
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


// Creative MIDI is upstream of the Yamaha bridge; only actually emitted events are recorded.
// No extra voice/channel, feedback, or endless scheduling.
export class CreativeMidi {
  constructor(emit,{later=setTimeout,cancel=clearTimeout}={}){
    this.emit=emit;this.later=(fn,ms)=>later(fn,ms);this.cancel=id=>cancel(id);this.held=new Map();this.sounding=new Map();this.timers=new Set();this.index=0;
    this.opts={arp:'off',bpm:80,echo:0};
  }
  configure(opts){
    this.opts={...this.opts,...opts};
    if(this.opts.arp==='off'){this.stopArp();}
    else if(this.held.size&&!this.running){this.running=true;this.index=0;this.tick();}
  }
  stopArp(){
    if(this.arpTimer!=null){this.cancel(this.arpTimer);this.timers.delete(this.arpTimer);this.arpTimer=null;}
    this.running=false;this.index=0;
    for(const [n,owner] of [...this.sounding])if(owner.arp)this.off(n);
  }
  schedule(fn,ms){
    if(this.timers.size>=128)return;
    const id=this.later(()=>{this.timers.delete(id);fn();},ms);this.timers.add(id);return id;
  }
  off(n){
    const owner=this.sounding.get(n);if(!owner)return;
    this.sounding.delete(n);this.emit([128|owner.ch,n,0],owner.generated);
  }
  attack(ch,n,v,generated=false,gate=0,arp=false){
    if(generated&&this.sounding.has(n))return;
    if(!generated&&this.sounding.has(n))this.off(n);
    const token={ch,generated,arp};this.sounding.set(n,token);
    this.emit([144|ch,n,v],generated);
    if(gate)this.schedule(()=>{if(this.sounding.get(n)===token)this.off(n);},gate);
  }
  echo(ch,n,v){
    const a=this.opts.echo;if(!a)return;
    const beat=60000/this.opts.bpm;
    for(let i=1;i<=2;i++)this.schedule(()=>{
      if(!this.sounding.has(n)&&!this.held.has(n))this.attack(ch,n,Math.max(1,Math.round(v*a*.62**(i-1))),true,Math.min(180,beat*.25));
    },beat*.5*i);
  }
  tick(){
    this.arpTimer=null;
    if(!this.held.size||this.opts.arp==='off'){this.stopArp();return;}
    const keys=[...this.held.keys()].sort((a,b)=>a-b);
    if(this.opts.arp==='down')keys.reverse();
    if(this.opts.arp==='updown'&&keys.length>2)keys.push(...keys.slice(1,-1).reverse());
    const n=keys[this.index++%keys.length],{ch,v}=this.held.get(n),step=30000/this.opts.bpm;
    // Add a quiet octave voice; never send a generated note-off for a physically held key.
    const extra=[n+12,n+24,n-12].find(k=>k>=21&&k<=108&&!this.held.has(k)&&!this.sounding.has(k));
    if(extra!==undefined)this.attack(ch,extra,Math.max(1,Math.round(v*.60)),true,step*.65,true);
    this.arpTimer=this.schedule(()=>this.tick(),step);
  }
  handle(d){
    const t=d[0]&240,ch=d[0]&15,n=d[1],v=d[2];
    if(t===176){this.emit(d,false);return;}
    if(t===144&&v){
      this.held.set(n,{ch,v});
      this.attack(ch,n,v);
      if(this.opts.arp!=='off'&&!this.running){this.running=true;this.index=0;this.arpTimer=this.schedule(()=>this.tick(),30000/this.opts.bpm);}
    }else if(t===128||t===144){
      const held=this.held.get(n);this.held.delete(n);
      if(held&&!this.sounding.get(n)?.generated){this.off(n);this.echo(ch,n,held.v);}
      if(!this.held.size)this.stopArp();
    }
  }
  reset(){
    for(const id of this.timers)this.cancel(id);this.timers.clear();
    for(const n of [...this.sounding.keys()])this.off(n);
    this.held.clear();this.running=false;this.arpTimer=null;this.index=0;
  }
}

// Simulated clock for the autonomous demo: no wall timers, same note collision rules.
export function creativePerformance(events,opts){
  if(opts.arp==='off'&&!opts.echo)return events;
  let now=0,id=0;const queue=new Map(),output=[];
  const fx=new CreativeMidi((d,generated)=>output.push({t:now,d,...(generated?{generated:true}:{})}),{
    later:(fn,ms)=>{queue.set(++id,{id,fn,t:now+ms});return id;},cancel:i=>queue.delete(i)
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
  flush(now+2000);fx.reset();
  return output;
}
