// Piano matter: unpitched mechanics only. No instrument synthesis or MIDI output.
export const SAMPLE_NAMES=['rel28','rel52','rel76','pedalD1','pedalU1'];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function matterProfile(id){
  // Felt attack, release, pedal; relative gains before global level.
  return [[0,0,0],[.10,.026,.018],[.012,.013,.012],[.023,.014,.014],[.009,.012,.012],[.075,.048,.038],[.045,.035,.026],[.014,.016,.017]][id]||[0,0,0];
}
export function eventKind(d){
  if(!d||d.length<3||(d[0]&15)!==0)return null;
  const mode=d[0]&240;
  if(mode===144&&d[2]>0)return 'attack';
  if(mode===128||(mode===144&&d[2]===0))return 'release';
  if(mode===176&&[64,67].includes(d[1]))return d[2]>=64?'down':'up';
  return null; // CC66 morph controller must not produce pedal noises.
}
export function releaseSample(note){return note<40?'rel28':note<64?'rel52':'rel76';}
export function noiseShape(sr,seed=1){
  const n=Math.ceil(sr*.105),out=new Float32Array(n);let low=0,previous=0;
  for(let i=0;i<n;i++){
    seed=(Math.imul(seed,1664525)+1013904223)|0;
    low=.83*low+.17*(seed/2147483648);
    const t=i/sr,env=Math.min(1,t/.004)*Math.exp(-t/.023);
    out[i]=(low-.42*previous)*env;previous=low;
  }return out;
}
let bytes;
async function loadBytes(){
  if(!bytes)bytes=Promise.all(SAMPLE_NAMES.map(async name=>{
    try{const r=await fetch(new URL('./mechanics/'+name+'.ogg',import.meta.url));if(!r.ok)throw Error('sample');return [name,await r.arrayBuffer()];}catch{return [name,null];}
  }));
  return bytes;
}
export class PianoMatter{
  constructor(c,target){
    this.c=c;this.target=target;this.bank=new Map();this.pressed=new Map();this.pedals=new Map();this.voices=new Set();this.seq=0;
    this.noises=Array.from({length:6},(_,i)=>{const a=noiseShape(c.sampleRate,i+43),b=c.createBuffer(1,a.length,c.sampleRate);b.getChannelData(0).set(a);return b;});
  }
  async prepare(){
    const assets=await loadBytes();
    await Promise.all(assets.map(async ([name,b])=>{if(b)try{this.bank.set(name,await this.c.decodeAudioData(b.slice(0)));}catch{}}));
    return this.bank.size;
  }
  trigger(d,t,morph,amount=1,offline=false){
    const kind=eventKind(d);if(!kind)return;
    const profile=matterProfile(morph),level=clamp(Number(amount)||0,0,1);
    let note=d[1],v=d[2],sample,amp,rate=1;
    const rnd=((Math.imul(++this.seq,2654435761)>>>0)%997)/997;
    if(kind==='attack'){this.pressed.set(note,v);sample=this.noises[this.seq%6];amp=profile[0]*(.35+.65*v/127);rate=.83+.30*rnd+.13*(note-60)/48;}
    else if(kind==='release'){
      if(!this.pressed.has(note))return;
      v=this.pressed.get(note);this.pressed.delete(note);sample=this.bank.get(releaseSample(note));amp=profile[1]*(.45+.55*v/127);rate=.92+.18*rnd;
    }else{
      const down=kind==='down';if((this.pedals.get(note)||false)===down)return;this.pedals.set(note,down);sample=this.bank.get(down?'pedalD1':'pedalU1');amp=profile[2];rate=.94+.12*rnd;note=60;
    }
    if(!sample||amp*level<=0||(!offline&&this.voices.size>=24))return;
    const c=this.c,source=c.createBufferSource(),g=c.createGain(),pan=c.createStereoPanner();
    source.buffer=sample;source.playbackRate.value=clamp(rate,.65,1.35);g.gain.value=amp*level;pan.pan.value=clamp((note-60)/76,-.55,.55);
    source.connect(g).connect(pan).connect(this.target);if(!offline){this.voices.add(source);source.onended=()=>this.voices.delete(source);}
    source.start(Math.max(0,t));
  }
  stop(){for(const s of this.voices)try{s.stop();}catch{}this.voices.clear();this.pressed.clear();this.pedals.clear();}
}
export async function scheduleMatter(c,target,events,morph,amount,offset=0){
  if(!morph||amount<=0)return;
  const m=new PianoMatter(c,target);await m.prepare();
  // Only original channel; ignore generated echo notes and expression.
  for(const e of events){const t=e.t/1000+offset;if(t>=0&&t<c.length/c.sampleRate)m.trigger(e.d,t,morph,amount,true);}
}
