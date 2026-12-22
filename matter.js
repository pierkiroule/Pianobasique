// Mécaniques réelles uniquement. Aucun bruit synthétique, grain ou attaque ajoutée.
export const SAMPLE_NAMES = ['rel28', 'rel52', 'rel76', 'pedalD1', 'pedalU1'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
export function matterGains(params = {}) {
  const m = params.matter || {};
  return {release:clamp(m.release,0,.12),pedal:clamp(m.pedal,0,.09)};
}
export function eventKind(d) {
  if (!d || d.length < 3 || (d[0] & 15) !== 0) return null;
  const mode=d[0]&240;
  if(mode===144&&d[2]>0)return 'attack'; // mémoriser uniquement la vélocité
  if(mode===128||(mode===144&&!d[2]))return 'release';
  // Échantillons de la pédale forte uniquement ; ne pas doubler CC67 ni CC66.
  if(mode===176&&d[1]===64)return d[2]>=64?'down':'up';
  return null;
}
export function releaseSample(note){return note<40?'rel28':note<64?'rel52':'rel76';}
let bytes;
async function loadBytes(){
  if(!bytes)bytes=Promise.all(SAMPLE_NAMES.map(async name=>{
    try{const r=await fetch(new URL('./mechanics/'+name+'.ogg',import.meta.url));if(!r.ok)throw Error('sample');return [name,await r.arrayBuffer()];}
    catch{return [name,null];}
  }));
  return bytes;
}
export class PianoMatter {
  constructor(c,target,params={}){
    this.c=c;this.target=target;this.params=params;this.bank=new Map();
    this.pressed=new Map();this.pedals=new Map();this.voices=new Set();this.recent=[];
  }
  async prepare(){
    const assets=await loadBytes();
    await Promise.all(assets.map(async ([name,b])=>{
      if(b)try{this.bank.set(name,await this.c.decodeAudioData(b.slice(0)));}catch{}
    }));
    return this.bank.size;
  }
  setParams(params){this.params=params;}
  trigger(d,t,params=this.params,offline=false){
    const kind=eventKind(d);if(!kind)return;
    const gains=matterGains(params);
    let note=d[1],v=d[2],sample,amp;
    if(kind==='attack'){this.pressed.set(note,v);return;}
    if(kind==='release'){
      if(!this.pressed.has(note))return;
      v=this.pressed.get(note);this.pressed.delete(note);
      sample=this.bank.get(releaseSample(note));amp=gains.release*(.35+.65*v/127);
    }else{
      const down=kind==='down';
      if((this.pedals.get(note)||false)===down)return;
      this.pedals.set(note,down);sample=this.bank.get(down?'pedalD1':'pedalU1');amp=gains.pedal;note=60;
    }
    if(!sample||amp<=0||!Number.isFinite(t)||!Number.isFinite(sample.duration)||sample.duration<=0)return;
    t=Math.max(0,t);
    // Même plafond de densité au rendu et en live : évite le claquement des accords.
    this.recent=this.recent.filter(e=>t-e<.08);
    if(this.recent.length>=3||(!offline&&this.voices.size>=12))return;
    amp/=Math.sqrt(1+this.recent.length);this.recent.push(t);
    const c=this.c,source=c.createBufferSource(),g=c.createGain(),pan=c.createStereoPanner();
    source.buffer=sample;
    const len=sample.duration,edge=Math.min(.022,len/3),end=t+len;
    g.gain.setValueAtTime(0,t);
    g.gain.linearRampToValueAtTime(amp,t+edge);
    g.gain.setValueAtTime(amp,end-edge);
    g.gain.linearRampToValueAtTime(0,end);
    pan.pan.value=clamp((note-60)/120,-.3,.3);
    // Tame the dominant sub-150 Hz energy and the perceptually sharp edge.
    const hp=c.createBiquadFilter(),lp=c.createBiquadFilter(),mid=c.createBiquadFilter();
    hp.type='highpass';hp.frequency.value=kind==='release'?130:105;hp.Q.value=.707;
    mid.type='peaking';mid.frequency.value=240;mid.Q.value=.85;mid.gain.value=-2.5;
    lp.type='lowpass';lp.frequency.value=3800;lp.Q.value=.707;
    source.connect(hp).connect(mid).connect(lp).connect(g).connect(pan).connect(this.target);
    if(!offline){
      const voice={source,gain:g};this.voices.add(voice);
      source.onended=()=>this.voices.delete(voice);
    }
    source.start(t);
  }
  stop(){
    const now=this.c.currentTime||0;
    for(const {source,gain} of this.voices)try{
      const p=gain.gain;
      if(p.cancelAndHoldAtTime)p.cancelAndHoldAtTime(now);
      else{p.cancelScheduledValues(now);p.setValueAtTime(p.value,now);}
      p.linearRampToValueAtTime(0,now+.012);source.stop(now+.014);
    }catch{try{source.stop();}catch{}}
    this.voices.clear();this.pressed.clear();this.pedals.clear();this.recent=[];
  }
}
export async function scheduleMatter(c,target,events,params,offset=0){
  const gains=matterGains(params);
  if(!gains.release&&!gains.pedal)return;
  const m=new PianoMatter(c,target,params);await m.prepare();
  for(const e of events){if(e.generated)continue;const t=e.t/1000+offset;if(t>=0&&t<c.length/c.sampleRate)m.trigger([e.d[0]&240,e.d[1],e.d[2]],t,params,true);}
}
