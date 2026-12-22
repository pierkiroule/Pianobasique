// Original, pre-rendered synthetic piano samples. Demo only; no MIDI or USB access.
import {wetSpace,acousticProfile,adaptiveWet} from './spatial.js';
export const ANCHORS=[24,36,48,60,72,84,96,108];
export function sampleFor(note){
  return ANCHORS.reduce((best,n)=>Math.abs(n-note)<Math.abs(best-note)?n:best,ANCHORS[0]);
}
export function planVoices(notes){
  if(notes.length>2500)throw Error('Démo trop dense : réduire les effets MIDI.');
  return notes.filter(n=>Number.isFinite(n.t)&&Number.isFinite(n.end)&&n.n>=0&&n.n<=127&&n.v>0).map(n=>({
    ...n,anchor:sampleFor(n.n),rate:2**((n.n-sampleFor(n.n))/12),
    level:.14*(Math.min(127,n.v)/127)**1.55,
    start:Math.max(0,n.t/1000),release:Math.max(n.t/1000+.015,n.end/1000)
  }));
}
let bank;
async function loadBank(c){
  if(!bank)bank=Promise.all(ANCHORS.map(async n=>{
    const r=await fetch(new URL('./demo-samples/'+n+'.ogg',import.meta.url));
    if(!r.ok)throw Error('Échantillon de démo indisponible : '+n);
    return [n,await c.decodeAudioData(await r.arrayBuffer())];
  })).then(p=>new Map(p)).catch(e=>{bank=null;throw e;});
  return bank;
}
export async function renderDemo(notes,events){
  const voices=planVoices(notes);
  if(!voices.length)throw Error('La démo ne contient aucune note.');
  const seconds=Math.max(...voices.map(n=>n.release))+1.1;
  if(seconds>45)throw Error('Démo limitée à 45 secondes.');
  const c=new OfflineAudioContext(2,Math.ceil(seconds*48000),48000);
  const samples=await loadBank(c);
  const bus=[c.createGain(),c.createGain()];
  bus[0].gain.value=1;bus[1].gain.value=.72;
  for(const b of bus)b.connect(c.destination);
  for(const e of events){
    const d=e.d;if(d[0]===177&&d[1]===11)bus[1].gain.setTargetAtTime(.72*d[2]/127,Math.max(0,e.t/1000),.035);
  }
  for(const n of voices){
    const source=c.createBufferSource(),gain=c.createGain(),filter=c.createBiquadFilter(),pan=c.createStereoPanner();
    source.buffer=samples.get(n.anchor);source.playbackRate.value=n.rate;
    filter.type='lowpass';filter.frequency.value=Math.min(11000,1500+70*n.v+Math.max(0,n.n-60)*90);filter.Q.value=.15;
    pan.pan.value=Math.max(-.68,Math.min(.68,(n.n-64)/64));
    const naturalEnd=n.start+source.buffer.duration/n.rate,end=Math.min(n.release+.65,naturalEnd);
    gain.gain.setValueAtTime(0,n.start);gain.gain.linearRampToValueAtTime(n.level,n.start+.006);
    if(n.release<naturalEnd){gain.gain.setValueAtTime(n.level,n.release);gain.gain.exponentialRampToValueAtTime(.0001,Math.max(n.release+.001,end));}
    source.connect(filter).connect(gain).connect(pan).connect(bus[n.ch===1?1:0]);
    source.start(n.start);source.stop(Math.max(n.start+.007,end));
  }
  return c.startRendering();
}
// Same principle as MasterLive: dry anchor and an independently modulated wet-only bus.
// The decoded note samples are never routed to MIDI/USB.
export async function demoAcoustics(buffer,events,mode,intensity,impulse,morph=0,offset=0,matter=null){
  const profile=acousticProfile(morph);
  const c=new OfflineAudioContext(2,buffer.length+Math.ceil(buffer.sampleRate*(profile.seconds+.2)),buffer.sampleRate);
  const s=c.createBufferSource();s.buffer=buffer;
  const amount=Math.max(0,Math.min(1,Number(intensity)||0));
  const mix=c.createGain(),dry=c.createGain(),bass=c.createBiquadFilter(),air=c.createBiquadFilter(),comp=c.createDynamicsCompressor();
  dry.gain.value=1-.18*amount;bass.type="lowshelf";bass.frequency.value=180;bass.gain.value=profile.bass*amount;air.type="highshelf";air.frequency.value=2300;air.gain.value=profile.air*amount;
  comp.threshold.value=-16;comp.ratio.value=1.8;comp.attack.value=.02;comp.release.value=.25;
  s.connect(dry).connect(mix);mix.connect(bass).connect(air).connect(comp).connect(c.destination);
  const hp=c.createBiquadFilter(),lp=c.createBiquadFilter(),verb=c.createConvolver(),wet=c.createGain();
  hp.type='highpass';hp.frequency.value=100;lp.type='lowpass';lp.frequency.value=profile.cutoff;verb.buffer=impulse(c,profile.seconds);
  s.connect(hp).connect(lp).connect(verb);wetSpace(c,verb,wet,mode);wet.connect(mix);
  const times=events.filter(e=>(e.d[0]&240)===144&&e.d[2]>0).map(e=>e.t/1000+offset).sort((a,b)=>a-b);
  let left=0,right=0;
  wet.gain.value=profile.room*amount;
  for(let t=0;t<buffer.duration;t+=.2){
    while(right<times.length&&times[right]<=t)right++;
    while(left<right&&times[left]<t-1.8)left++;
    const density=right-left;
    wet.gain.setTargetAtTime(profile.room*adaptiveWet(amount,density),t,.25);
    lp.frequency.setTargetAtTime(profile.cutoff-Math.min(profile.cutoff*.45,density*100),t,.3);
  }
  if(matter)await matter(c,mix,events,morph,amount,offset);
  s.start();return c.startRendering();
}
