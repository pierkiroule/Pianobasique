import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
new Function(script.replace(/^import .*;$/gm,''));

assert.ok(!script.includes('createOscillator'),'Aucun piano virtuel dans la vue');
assert.ok(script.includes('capturePiano('),'Rendu matériel conservé');
assert.ok(script.includes('mute.gain.value=0'),'Aucun monitoring USB');
assert.ok(script.includes('out.send(e.d'),'Les événements du pianiste sont rejoués tels quels');

const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
assert.equal(new Set(ids).size,ids.length,'Identifiants uniques');
for(const x of script.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(x[1]),'Élément manquant '+x[1]);
assert.equal((html.match(/<main[\s>]/g)||[]).length,1,'Une seule vue');

// Une seule vue : plus de catalogue, de rack MIDI ni d'écrans secondaires.
for(const dead of ['MORPHOSES','arpMode','echoCount','harmonyMix','voiceMessages','texturePlan','buildMorphUI','loopConfirm','audioScan']){
  assert.ok(!script.includes(dead),'Code obsolète supprimé : '+dead);
}
assert.ok(script.includes('for(const m of MACROS)'),'Curseurs générés depuis les macros');
assert.ok(script.includes("$('macroList').append(label)"));
assert.ok(script.includes('await acoustic.awaitFreshSignal();')&&script.includes('acoustic.enable();'),'Activation confirmée après le test anti-larsen');
assert.ok(script.includes('yamaha.length===1')&&script.includes('usb.length===1')&&!script.includes('clean.length===1'),'Sélection automatique USB limitée aux ports identifiés');

const cap=script.slice(script.indexOf('async function capturePiano('),script.indexOf('async function finishLivePCM('));
assert.ok(cap.length>500,'Capture USB présente');
for(const forbidden of ['voiceMessages(','out.send([192','out.send([176+ch,0,','out.send([176+ch,32,']){
  assert.ok(!cap.includes(forbidden),'Aucune sélection de voix pendant la capture : '+forbidden);
}

const logic=script.slice(script.indexOf('function pianoPerformance('),script.indexOf('function sounding('))
 +script.slice(script.indexOf('function sounding('),script.indexOf('function normalize('))
 +script.slice(script.indexOf('function vlq('),script.indexOf("$('midiExport').onclick"));
const api=new Function('const mode=e=>e.d[0]&240,channel=e=>e.d[0]&15,on=e=>mode(e)===144&&e.d[2]>0,off=e=>mode(e)===128||(mode(e)===144&&e.d[2]===0);'+logic+';return {pianoPerformance,sounding,vlq,midiFile};')();

assert.deepEqual(api.pianoPerformance([{t:0,d:[192,3]},{t:1,d:[176,0,108]},{t:2,d:[176,32,1]},{t:3,d:[144,60,90]}]),[{t:3,d:[144,60,90]}],'Program Change et Bank Select jamais rejoués');

const pedalTake=[{t:0,d:[144,60,90]},{t:100,d:[176,64,127]},{t:200,d:[128,60,0]},{t:500,d:[176,64,0]}];
assert.equal(api.sounding(pedalTake)[0].end,500,'Pédale sustain respectée');
assert.equal(api.sounding([{t:0,d:[144,60,90]},{t:200,d:[128,60,0]}])[0].end,200);

assert.deepEqual(api.vlq(128),[129,0]);
const midi=new Uint8Array(await api.midiFile(pedalTake).arrayBuffer());
assert.equal(Buffer.from(midi.slice(0,4)).toString(),'MThd');
assert.equal(Buffer.from(midi.slice(14,18)).toString(),'MTrk');
assert.equal(new DataView(midi.buffer).getUint32(18),midi.length-22,'Taille de piste cohérente');
assert.ok(!midi.some((b,i)=>i>21&&(b&240)===192),'Aucun Program Change dans le MIDI exporté');

const mac=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../macros.js',import.meta.url),'utf8')).toString('base64'));
const {acousticParams,midiCc}=mac;
const p=acousticParams({felt:40,warmth:60,mechanics:30,resonance:50,space:50,intensity:100});
const msgs=midiCc(p);
assert.ok(msgs.length>0);
for(const msg of msgs){
  assert.ok(msg[0]>=176&&msg[0]<192,'Le direct MIDI ne sort que des contrôleurs');
  assert.ok(msg[1]>=0&&msg[1]<=127&&msg[2]>=0&&msg[2]<=127);
}
assert.ok(!msgs.some(msg=>msg[1]===0||msg[1]===32),'Aucun Bank Select');
assert.match(script,/if\(native.active&&!stopNative\(\)\)/,'Retour Local Control avant le rendu');
assert.match(script,/if\(pcmFinishTask\)await pcmFinishTask/,'Fin PCM attendue avant fermeture');
assert.match(script,/if\(!takeNative\)return audioParams\(params\)/,'Traitement natif distinct');
assert.match(script,/felt:0/,'Pas de double Feutre à la capture Yamaha');
console.log('Vue unique, DOM, MIDI, sauvegarde PCM, transitions et SMF : OK');

