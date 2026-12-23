import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../master-live.js',import.meta.url),'utf8');
const spatial='data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../spatial.js',import.meta.url),'utf8')).toString('base64');
const matter='data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../matter.js',import.meta.url),'utf8')).toString('base64');
const {MasterLive,TextureLive,makeImpulse,resumeAudio}=await import('data:text/javascript;base64,'+Buffer.from(code.replace('./spatial.js',spatial).replace('./matter.js',matter)).toString('base64'));

const a=new MasterLive(()=>{});
assert.throws(()=>a.enable(),/Test/,'Activation verrouillée par le test anti-boucle');
assert.equal(a.startRecording(),false,'Pas de capture sans audio');
a.setParams({wet:.3,wetCut:5000,lowShelf:4,air:-2,seconds:2.6,intensity:1,width:1.3,spread:60,matter:{attack:.4}});
assert.equal(a.params.wet,.3,'Paramètres acoustiques mémorisés');
a.mute();
assert.equal(a.enabled,false);
a.enabled=true;a.verified=true;a.recording=true;a.stats=[];a.signal=0;
a.message({stats:{peak:.95,rms:.2,channels:2,diff:.2}});
assert.equal(a.enabled,true,'Un simple pic musical ne coupe pas le retour');
a.lastNoteAt=performance.now()-3000;
for(let i=0;i<8;i++)a.message({stats:{peak:.5,rms:.2,channels:2,diff:.2}});
assert.equal(a.enabled,false,'Signal fort persistant sans nouvelle note : retour coupé');
assert.equal(a.captureInvalid,true,'PCM potentiellement contaminé rejeté');
assert.equal(a.verified,false);
const fresh=new MasterLive(()=>{});
fresh.active=true;fresh.verified=true;
const tick=setInterval(()=>{fresh.lastStatsAt=performance.now();},50);
try{await fresh.awaitFreshSignal();assert.ok(performance.now()-fresh.lastStatsAt<250);}
finally{clearInterval(tick);}
fresh.active=false;
await assert.rejects(()=>fresh.awaitFreshSignal(),/interrompu/);


const c={sampleRate:1000,createBuffer:(ch,n)=>{const chans=Array.from({length:ch},()=>new Float32Array(n));return {getChannelData:i=>chans[i]};}};
const b=makeImpulse(c,2);
assert.equal(b.getChannelData(0)[0],0,'Pré-délai de l’IR');
assert.notDeepEqual(b.getChannelData(0),b.getChannelData(1),'IR stéréo décorrélée');
assert.equal(b.getChannelData(0).length,2000);
assert.ok(b.getChannelData(0).reduce((s,v)=>s+v*v,0)>.4&&b.getChannelData(0).reduce((s,v)=>s+v*v,0)<1.2,'IR énergie bornée');

// Retour wet-only, micros virtuels, limiteur : jamais de réinjection directe.
assert.match(code,/connect\(this\.air\)\.connect\(verb\)/);
assert.match(code,/wetSpace\(c, verb, this\.mics\.input, this\.mode\)/);
assert.match(code,/this\.mics\.output\.connect\(this\.wet\)\.connect\(limiter\)/);
assert.match(code,/limiter\.connect\(ceiling\)\.connect\(this\.returnGate\)\.connect\(c\.destination\)/);
assert.match(code,/this\.delayGate\.connect\(limiter\)/);
assert.match(code,/this\.returnGate\.gain\.value=0/);
assert.match(code,/verb\.normalize=false/);
assert.ok(code.includes('async awaitFreshSignal()'));
assert.ok(!code.includes('this.src.connect(c.destination'),'Aucun chemin direct vers la sortie');
assert.ok(!code.includes('this.node.connect(c.destination'));
assert.match(code,/irTimer/,'IR régénérée avec anti-rebond');
assert.match(code,/latencyHint: 'interactive'/,'Latence interactive');

let Processor;
globalThis.sampleRate=48000;
const messages=[];
globalThis.AudioWorkletProcessor=class {constructor(){this.port={onmessage:null,postMessage:m=>messages.push(m)};}};
globalThis.registerProcessor=(name,cls)=>{Processor=cls;};
new Function(readFileSync(new URL('../live-pcm.js',import.meta.url),'utf8'))();
const p=new Processor();
p.port.onmessage({data:'start'});
const l=new Float32Array(128).fill(.1),r=new Float32Array(128).fill(.2),out=[new Float32Array(128),new Float32Array(128)];
p.process([[l,r]],[out]);
assert.deepEqual(out[0],l,'Passthrough intact');
assert.deepEqual(out[1],r);
p.port.onmessage({data:'stop'});
assert.equal(messages[0].l.length,128);
assert.equal(messages[0].r[0],r[0]);
assert.equal(messages[1].done,true);
assert.ok(messages[0].l!==l,'Tampon de capture copié, pas partagé');
console.log('MasterLive : verrou anti-boucle, wet-only, micros virtuels, IR et capture PCM : OK');


// The independent output bus opens and probes without acquiring a media stream.
const fakeParam=()=>({value:0,setValueAtTime(){},linearRampToValueAtTime(){},setTargetAtTime(){},cancelScheduledValues(){}});
let starts=0,stops=0;
const fakeNode=()=>({gain:fakeParam(),frequency:fakeParam(),threshold:fakeParam(),ratio:fakeParam(),attack:fakeParam(),connect(n){return n},start(){starts++},stop(){stops++},disconnect(){}});
const Original=globalThis.AudioContext;
globalThis.AudioContext=class{
  constructor(){this.state='suspended';this.currentTime=0;this.destination=fakeNode();}
  async resume(){this.state='running';}
  async close(){this.state='closed';}
  createGain(){return fakeNode();}
  createDynamicsCompressor(){return fakeNode();}
  createBiquadFilter(){return fakeNode();}
  createOscillator(){return fakeNode();}
  createAnalyser(){return {...fakeNode(),getFloatTimeDomainData(a){a.fill(.02);}};}
  createBufferSource(){return fakeNode();}
};
try{
  const x=new TextureLive();await x.open();
  assert.equal(x.active,true);x.probe();assert.equal(starts,2);assert.equal(stops,2);
  x.set({intensity:1,matter:{}},{},.5);assert.ok(x.loop);
  assert.ok(x.ambienceMeter()>.019);
  await x.close();assert.equal(x.active,false);assert.equal(x.c,null);
  assert.ok(!code.slice(code.indexOf('export class TextureLive')).includes('getUserMedia'));
}finally{globalThis.AudioContext=Original;}
console.log('Sortie autonome : deux sons, aucun microphone, fermeture propre : OK');

const separate=new MasterLive(()=>{});
separate.active=true;separate.ambientSource={stop(){throw Error('Ambiance coupée par le mute FX');}};
separate.mute();assert.ok(separate.ambientSource);assert.equal(separate.enabled,false);
assert.match(code,/this.ambientMeter.connect\(c.destination\)/);
console.log('Ambiance indépendante de la coupure FX : OK');
