import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// macros.js now imports lutherie.js, which a data: URL cannot resolve.
const m=await import(new URL('../macros.js',import.meta.url).href+'?t='+Date.now());
const {MACROS,DEFAULT_MACROS,NEUTRAL_MACROS,normalizeMacros,acousticParams,midiCc,MIDI_CC_RESET,orbVisual,envelope,legacyMacros}=m;
const {engineState,velocity}=await import('../lutherie.js');

assert.deepEqual(MACROS.map(x=>x.id),['felt','touch','warmth','mechanics','resonance','space','intensity']);
assert.equal(DEFAULT_MACROS.intensity,100,'Intensité 100 % par défaut');
assert.equal(NEUTRAL_MACROS.intensity,100);
for(const x of MACROS)assert.ok(x.name&&x.hint,'Macro documentée : '+x.id);

const n=normalizeMacros({});
for(const x of MACROS){assert.ok(n[x.id]>=0&&n[x.id]<=1);}
assert.equal(normalizeMacros({felt:150}).felt,1);
assert.equal(normalizeMacros({felt:-20}).felt,0);
assert.equal(normalizeMacros({felt:'abc'}).felt,0);
assert.equal(normalizeMacros({intensity:0}).intensity,0);

const corners=[0,25,50,75,100];
let checked=0;
for(const felt of corners)for(const warmth of corners)for(const mechanics of corners)for(const resonance of corners)for(const space of corners)for(const intensity of [0,100]){
  const p=acousticParams({felt,warmth,mechanics,resonance,space,intensity});
  for(const key of ['cutoff','wetCut','lowShelf','presence','air','wet','seconds','room','width','spread','limiter','reverbCC','chorusCC']){
    assert.ok(Number.isFinite(p[key]),key+' fini');
  }
  assert.ok(p.cutoff>=7800&&p.cutoff<=16000,'cutoff borné');
  assert.ok(p.seconds>=1.1&&p.seconds<=3.6,'IR bornée');
  assert.ok(p.width>=1&&p.width<=1.6,'largeur bornée');
  assert.ok(p.wet>=0&&p.wet<=.6,'wet borné');
  assert.ok(p.lowShelf>=0&&p.lowShelf<=8,'graves bornés');
  assert.ok(p.reverbCC>=0&&p.reverbCC<=127&&p.chorusCC>=0&&p.chorusCC<=127,'CC bornés');
  assert.ok(p.matter.release>=0&&p.matter.release<=.12&&p.matter.pedal<=.09&&!('attack' in p.matter)&&!('texture' in p));
  checked++;
}
assert.ok(checked===corners.length**5*2);

const base=acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:50,intensity:100});
assert.ok(acousticParams({...{felt:90},warmth:50,mechanics:25,resonance:40,space:50,intensity:100}).cutoff<base.cutoff,'Feutre assombrit');
assert.ok(acousticParams({felt:20,warmth:95,mechanics:25,resonance:40,space:50,intensity:100}).lowShelf>base.lowShelf,'Chaleur arrondit les basses');
assert.ok(acousticParams({felt:20,warmth:50,mechanics:25,resonance:95,space:50,intensity:100}).seconds>base.seconds,'Résonance prolonge');
assert.ok(acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:95,intensity:100}).width>base.width,'Espace élargit');
assert.ok(acousticParams({felt:20,warmth:50,mechanics:95,resonance:40,space:50,intensity:100}).matter.release>base.matter.release,'Mécaniques présentes');
assert.ok(acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:50,intensity:50}).wet<base.wet,'Intensité module le mélange');
assert.equal(acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:50,intensity:0}).wet,0,'Intensité 0 = piano original');

const cc=midiCc(base);
for(const msg of cc){
  assert.equal(msg[0]&240,176,'Contrôleur seulement');
  assert.equal(msg[0]&15,1,'Canal FX');
  assert.ok([91,93].includes(msg[1]),'CC réverbération ou chorus');
  assert.ok(msg[2]>=0&&msg[2]<=127);
}
assert.deepEqual(midiCc(base,{91:base.reverbCC,93:base.chorusCC}),[],'Aucun CC redondant');
for(const msg of MIDI_CC_RESET){assert.equal(msg[0]&240,176);assert.equal(msg[2],0);}
assert.ok(!cc.some(msg=>(msg[0]&240)===144||(msg[0]&240)===192),'Jamais de note ni de Program Change');

const cold=orbVisual(acousticParams({felt:20,warmth:10,mechanics:25,resonance:40,space:50,intensity:100}),.5,0);
const warm=orbVisual(acousticParams({felt:20,warmth:95,mechanics:25,resonance:40,space:50,intensity:100}),.5,0);
assert.ok(warm.hue<cold.hue,'Chaleur réchauffe l’O•°');
assert.ok(orbVisual(acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:50,intensity:100}),1,0).scale>orbVisual(acousticParams({felt:20,warmth:50,mechanics:25,resonance:40,space:50,intensity:20}),1,0).scale);
assert.ok(orbVisual(acousticParams({felt:95,warmth:50,mechanics:25,resonance:40,space:50,intensity:100}),0,0).blur>orbVisual(acousticParams({felt:0,warmth:50,mechanics:25,resonance:40,space:50,intensity:100}),0,0).blur);
assert.ok(orbVisual(base,1,0).rings>=1&&orbVisual(base,1,0).rings<=6);
assert.ok(orbVisual(base,1,0).ticks>=0);

const env=envelope([{t:0,d:[144,60,100]},{t:500,d:[144,64,20]},{t:600,d:[128,60,0]}],1000);
assert.equal(env.length,21);
assert.ok(env[0]>.7&&env[0]<=1);
assert.ok(env[10]<env[0]&&env[10]>0,'Décroissance douce');
assert.ok(env.every(Number.isFinite));

const legacy=legacyMacros({morphId:0});
assert.deepEqual(legacy,{felt:0,warmth:0,mechanics:0,resonance:0,space:0,intensity:100});
const legacy2=legacyMacros({morphId:2});
for(const x of MACROS.filter(x=>x.id!=='touch'))assert.ok(legacy2[x.id]>=0&&legacy2[x.id]<=100);
assert.equal(legacy2.intensity,100);
assert.deepEqual(legacyMacros({morphId:99}),legacyMacros({morphId:7}),'Index hors plage borné');
console.log('Macros : bornes, monotonicité, CC sûrs, O•° et compatibilité des prises : OK');


// Reproduction des trames confirmées par le CLP-825 : pas de pan ni de chorus.
const {YamahaLive,yamahaVoice,nativeSettings,nativeVelocity,nativePerformance}=m;
assert.deepEqual(yamahaVoice('bosendorfer'),[[176,0,108],[176,32,6],[192,0]]);
assert.deepEqual(yamahaVoice('cfx'),[[176,0,108],[176,32,0],[192,0]]);
assert.throws(()=>yamahaVoice('cfx',9));
const p50=acousticParams({felt:50,intensity:100}),p100=acousticParams({felt:100,intensity:100});
assert.deepEqual(nativeSettings(p50),{felt:.5,softness:.35,brightness:40,soft:0});
assert.deepEqual(nativeSettings(p100),{felt:1,softness:.35,brightness:16,soft:127});
assert.equal(nativeSettings(acousticParams({felt:100,intensity:0})).brightness,64);
assert.equal(nativeVelocity(100,0,0),100);
assert.ok(nativeVelocity(100,0,1)<nativeVelocity(100,0,0));
assert.ok(nativeVelocity(100,1)<100);
let now=0;
const sent=[],out={state:'connected',send:d=>sent.push([...d])},bridge=new YamahaLive(()=>now);
bridge.start(out,'bosendorfer',0,0,p50);
// CC74/CC67 étaient mesurés sans effet sur le CLP-825 : rien ne part sans scan.
assert.deepEqual(sent,[[176,0,108],[176,32,6],[192,0],[176,122,0]],'Aucun contrôleur non validé');
bridge.set(p50);assert.equal(sent.length,4,'Pas de CC redondant');
assert.deepEqual([...bridge.allow([74,67])].sort((a,b)=>a-b),[64,66,67,74],'Capacités mesurées');
bridge.set(p50);assert.deepEqual(sent.slice(-2),[[176,74,40],[176,67,0]],'Contrôleurs validés rétablis');
bridge.allow([]);
now=10;bridge.receive([144,60,90]);
// The live path and the exported take share the lutherie law, so they cannot drift.
assert.deepEqual(sent.at(-1),[144,60,velocity(90,engineState(p50.macros),60,engineState(p50.macros).variation,0)]);
assert.equal(bridge.receive(sent.at(-1)),false,'Écho immédiat filtré');
now=20;bridge.receive([176,64,127]);assert.deepEqual(sent.at(-1),[176,64,127]);
now=30;bridge.receive([176,66,127]);assert.deepEqual(sent.at(-1),[176,66,127]);
bridge.allow([74,67]);
bridge.set(p100);assert.deepEqual(sent.slice(-2),[[176,74,16],[176,67,127]]);
bridge.allow([]);
bridge.receive([176,10,0]);assert.deepEqual(sent.at(-1),[176,10,0],'Panoramique émis par le piano relayé');
bridge.receive([176,3,20]);assert.ok(!sent.some(d=>d[0]===176&&d[1]===3),'Contrôleur hors flux non transmis');
assert.equal(bridge.stop(),true);assert.ok(sent.some(d=>d[0]===128&&d[1]===60));assert.deepEqual(sent.at(-1),[176,122,127]);
bridge.start(out,'cfx',0,1,p50);out.state='disconnected';assert.equal(bridge.stop(),false);assert.equal(bridge.needsLocalOn,true);
out.state='connected';assert.equal(bridge.stop(),true);assert.deepEqual(sent.at(-1),[176,122,127]);
const replay=nativePerformance([{t:0,d:[144,60,90]},{t:100,d:[176,66,127]},{t:200,d:[128,60,0]},{t:300,d:[176,10,0]}],{source:0,channel:1,params:p100});
assert.deepEqual(replay,[{t:0,d:[145,60,velocity(90,engineState(p100.macros),60,0)]},{t:100,d:[177,66,127]},{t:200,d:[129,60,0]},{t:300,d:[177,10,0]}],'Panoramique conservé dans la prise');

// --- expressive stream ----------------------------------------------------
// A CC88 prefix belongs to the note that follows it: both are shaped together, in order,
// so the instrument's 14-bit resolution survives.
const wide=[{t:0,d:[176,88,100]},{t:0,d:[144,60,64]},{t:10,d:[160,60,77]},{t:20,d:[128,60,0]}];
const replayed=nativePerformance(wide,{source:0,channel:1,params:p50});
assert.equal(replayed[0].d[1],88,'préfixe réémis avant la note');
assert.equal(replayed[1].d[0],145,'note-on après son préfixe');
assert.deepEqual(replayed[2],{t:10,d:[161,60,77]},'aftertouch polyphonique intact');
assert.deepEqual(replayed[3],{t:20,d:[129,60,0]},'note-off intact');

const live2=new YamahaLive(()=>0),sent2=[],out2={state:'connected',send:d=>sent2.push([...d])};
live2.start(out2,'cfx',0,0,p50);
const before=sent2.length;
live2.receive([176,88,100]);assert.equal(sent2.length,before,'préfixe retenu, pas envoyé seul');
live2.receive([144,62,64]);
assert.equal(sent2.at(-2)[0],176);assert.equal(sent2.at(-2)[1],88,'préfixe recomposé');
assert.equal(sent2.at(-1)[0],144);assert.equal(sent2.at(-1)[1],62,'note après préfixe');
live2.receive([160,62,90]);assert.deepEqual(sent2.at(-1),[160,62,90],'aftertouch relayé');
live2.receive([224,0,64]);assert.deepEqual(sent2.at(-1),[224,0,64],'pitch bend relayé');
live2.receive([176,19,16]);assert.deepEqual(sent2.at(-1),[176,19,16],'accélération de touche relayée');
live2.stop();
console.log('Yamaha Live : banques, stéréo sans CC10, feutre, pédales, échos, restauration et relecture : OK');

const chord=[{t:0,d:[144,60,90]},{t:10,d:[144,64,80]},{t:20,d:[144,67,80]},{t:1200,d:[128,60,0]},{t:1201,d:[128,64,0]},{t:1202,d:[128,67,0]}];
const opts={particles:'halo',density:.65,presence:.8,variation:.7,trail:.8,bpm:80,echo:0};
const cloud=m.creativePerformance(chord,opts);
assert.deepEqual(cloud.filter(e=>!e.generated),chord,'Le jeu original est intact');
const notes=cloud.filter(e=>e.generated&&e.d[0]===144);
assert.ok(notes.length>=2,'Nuage réellement généré');
assert.ok(notes.every(e=>[0,4,7].includes(e.d[1]%12)&&e.d[1]>=45&&e.d[1]<=100&&e.d[2]<=65));
assert.equal(notes.length,cloud.filter(e=>e.generated&&e.d[0]===128).length,'Gates équilibrés');
assert.ok(notes.some(e=>e.t>1202),'Rémanence après relâchement');
assert.deepEqual(cloud,m.creativePerformance(chord,opts),'Rendu démo déterministe');
assert.deepEqual(m.creativePerformance(chord,{...opts,particles:'off'}),chord);
assert.deepEqual(m.creativePerformance(chord,{...opts,presence:0}),chord);
assert.notDeepEqual(m.creativePerformance(chord,{...opts,particles:'rosee'}),cloud);
const echoes=m.creativePerformance(chord.slice(0,1).concat(chord.slice(3,4)),{particles:'off',bpm:80,echo:.8});
assert.equal(echoes.filter(e=>e.d[0]===144).length,3,'Two finite echoes');
assert.equal(echoes.filter(e=>e.d[0]===144).length,echoes.filter(e=>e.d[0]===128).length);
const overlap=[{t:0,d:[144,60,90]},{t:400,d:[144,72,80]},{t:1000,d:[128,72,0]},{t:1200,d:[128,60,0]}];
const overlapping=m.creativePerformance(overlap,opts);
assert.deepEqual(overlapping.filter(e=>!e.generated),overlap);
assert.ok(!overlapping.some(e=>e.generated&&e.d[1]===72&&e.t>400&&e.t<1000),'Pas de collision avec la note physique');
const pedal=[{t:0,d:[176,64,127]},{t:10,d:[144,60,95]},{t:100,d:[128,60,0]},{t:3000,d:[176,64,0]}];
const pc=m.creativePerformance(pedal,opts);
assert.deepEqual(pc.filter(e=>!e.generated),pedal);
assert.ok(pc.some(e=>e.generated&&e.d[0]===144&&e.t>100&&e.t<3000),'Sustain nourrit le nuage');
assert.ok(!pc.some(e=>e.generated&&e.d[0]===144&&e.d[1]===60&&e.t<3000),'Sustain physique protégé');
console.log('Particules sensibles : notes originales intactes, octaves, rémanence, sustain et collisions : OK');

// Exercise the actual connection handler with a simulated Android Web MIDI API.
const {runInNewContext}=await import('node:vm');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const midiCode=html.slice(html.indexOf('// ---------- MIDI ----------'),html.indexOf("$('nativeOff').onclick"));
const makePort=(id,name='',manufacturer='')=>({id,name,manufacturer,state:'connected',open:async()=>{}});
const makeAccess=(ins=[],outs=[])=>({inputs:new Map(ins.map(p=>[p.id,p])),outputs:new Map(outs.map(p=>[p.id,p]))});
function connectHarness(accesses,onWait=()=>{}){
  const els=new Map(),errors=[],starts=[];
  const el=id=>{
    if(!els.has(id))els.set(id,{value:id==='nativeMode'?'native':'',options:[],replaceChildren(...args){this.options=args;this.value='';},add(o){this.options.push(o);},pause(){}});
    return els.get(id);
  };
  let requests=0,waits=0;
  const native={active:false,needsLocalOn:false,start(...args){starts.push(args);this.active=true;}};
  const ctx={
    $:el,Option:function(text,value){this.text=text;this.value=value;},navigator:{requestMIDIAccess:async opts=>{assert.equal(opts.sysex,false);return accesses[Math.min(requests++,accesses.length-1)];}},
    busy:false,rec:false,openingUSB:false,connecting:false,midi:null,input:null,native,
    document:{hidden:false},clearError(){},error:e=>errors.push(e.message),update(){},shutdownAcoustic:async()=>{},ensureAmbienceRoute:async()=>{},nativeConfig:()=>({}),creative:{configure(){}},creativeOptions:()=>({}),
    setTimeout(fn){onWait(++waits);fn();},stopNative:()=>true,stopRecord(){},
  };
  runInNewContext(midiCode,ctx);
  return {connect:()=>el('connect').onclick(),el,ctx,starts,errors,requests:()=>requests,waits:()=>waits};
}
const yamIn=makePort('i','Clavinova'),yamOut=makePort('o','Clavinova');
const empty=makeAccess(),ready=makeAccess([yamIn],[yamOut]);
const retry=connectHarness([empty,ready]);
await retry.connect();
assert.match(retry.errors[0],/Aucun piano MIDI détecté.*0 entrée/);
assert.equal(retry.waits(),12);
assert.equal(retry.el('advanced').open,true);
await retry.connect();
assert.equal(retry.requests(),2,'Un nouvel accès est demandé après une liste vide');
assert.equal(retry.starts.length,1);
assert.equal(empty.onstatechange,null,'Ancien écouteur détaché');
const late=makeAccess();
const delayed=connectHarness([late],n=>{if(n===2)late.inputs.set('i',yamIn);if(n===4)late.outputs.set('o',yamOut);});
await delayed.connect();
assert.equal(delayed.starts.length,1,'Ports Android tardifs acceptés');
assert.equal(delayed.waits(),4);
const multiple=makeAccess([makePort('a'),makePort('b')],[yamOut]);
const ambiguous=connectHarness([multiple]);
await ambiguous.connect();
assert.match(ambiguous.errors[0],/Plusieurs entrées MIDI détectées/);
assert.equal(ambiguous.starts.length,0);
const missingOut=connectHarness([makeAccess([yamIn])]);
await missingOut.connect();
assert.match(missingOut.errors[0],/aucune sortie/);
const vendor=connectHarness([makeAccess([makePort('x','USB MIDI','Yamaha')],[makePort('y','USB MIDI','Yamaha')])]);
await vendor.connect();
assert.equal(vendor.starts.length,1,'Fabricant Yamaha reconnu même avec un nom générique');
const unrelated=connectHarness([makeAccess([makePort('x','USB MIDI')],[makePort('y','USB MIDI')])]);
await unrelated.connect();
assert.equal(unrelated.starts.length,0,'Ne jamais désactiver Local Control sur un appareil non identifié');
console.log('Web MIDI Android : nouvelle tentative, ports tardifs, ambiguïté, sortie manquante et fabricant : OK');

// Chrome's native timers can throw if invoked as methods on a CreativeMidi instance.
let timerSeq=0;
const pendingTimers=new Map();
const strictTimer=(function(fn,ms){assert.equal(this,undefined,'Timer called without a foreign receiver');pendingTimers.set(++timerSeq,fn);return timerSeq;});
const strictClear=(function(id){assert.equal(this,undefined,'Clear timer called without a foreign receiver');pendingTimers.delete(id);});
const fxWithNativeTimers=new m.CreativeMidi(()=>{}, {later:strictTimer,cancel:strictClear,now:()=>0});
fxWithNativeTimers.configure({particles:'halo'});
fxWithNativeTimers.handle([144,60,90]);
assert.equal(pendingTimers.size,1);
fxWithNativeTimers.reset();
assert.equal(pendingTimers.size,0);

const safeMap=makeAccess([makePort('i','Clavinova')],[makePort('o','Clavinova')]);
safeMap.inputs.values=()=>{throw new TypeError('Illegal invocation');};
safeMap.outputs.values=()=>{throw new TypeError('Illegal invocation');};
let opened=false,attached=false;
safeMap.inputs.get('i').open=async()=>{opened=true;};
safeMap.inputs.get('i').addEventListener=(type,listener)=>{assert.equal(type,'midimessage');assert.equal(opened,true);attached=true;};
const branded=connectHarness([safeMap]);
await branded.connect();
assert.equal(attached,true,'Listen after explicit open');
assert.equal(branded.starts.length,1,'No values iterator required');

const broken=makeAccess([makePort('i','Clavinova')],[makePort('o','Clavinova')]);
broken.outputs.get('o').open=async()=>{throw new TypeError('Illegal invocation');};
const fail=connectHarness([broken]);
await fail.connect();
assert.match(fail.errors[0],/Ouverture MIDI sortie : Illegal invocation/);
assert.equal(fail.starts.length,0,'Never turn Local Control off on failed port open');
console.log('Android V20 : native timer receiver, MIDI maplike, explicit open and error stage : OK');
