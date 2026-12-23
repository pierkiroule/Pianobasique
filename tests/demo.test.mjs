import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
const code=readFileSync(new URL('../demo-piano.js',import.meta.url),'utf8');
const spatial='data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../spatial.js',import.meta.url),'utf8')).toString('base64');
const {ANCHORS,sampleFor,planVoices}=await import('data:text/javascript;base64,'+Buffer.from(code.replace('./spatial.js',spatial)).toString('base64'));

assert.equal(sampleFor(60),60);
assert.equal(sampleFor(61),60);
assert.equal(sampleFor(20),24);
const notes=planVoices([{n:72,v:100,t:100,end:500,ch:0},{n:61,v:60,t:200,end:700,ch:1}]);
assert.equal(notes[0].rate,1);
assert.ok(notes[1].rate>1);
assert.ok(notes[0].level>notes[1].level);
assert.equal(notes[1].release,.7);
assert.ok(planVoices([{n:60,v:100,t:0,end:100}],100)[0].level<planVoices([{n:60,v:100,t:0,end:100}],0)[0].level,'Feutre adoucit la démo');
assert.throws(()=>planVoices(Array(2501).fill({})),/dense/);

let bytes=0;
for(const n of ANCHORS){
  const file=new URL('../demo-samples/'+n+'.ogg',import.meta.url);
  assert.equal(readFileSync(file).subarray(0,4).toString(),'OggS');
  bytes+=statSync(file).size;
}
assert.ok(bytes<200000,'Banque de démo légère');

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.match(html,/if\(takeIsDemo\)\{[\s\S]{0,200}?renderDemo\(sounding\(events\),events,params\)/,'Démo sans piano');
assert.match(html,/takeIsDemo=true;takeNative=null;take=\[\];duration=8000/);
assert.match(html,/capturePiano\(events\)/,'Parcours réel séparé');
assert.match(html,/demoAcoustics\(source,events,\{space:'natural',params/,'Traitement identique en démo et en réel');

const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
assert.match(sw,/demo-samples/);
assert.match(sw,/macros\.js/);
assert.match(sw,/pianobasique-o-v19/,'Cache PWA versionné');
assert.match(code,/OfflineAudioContext/);
assert.match(code,/virtualMics/);
assert.match(code,/dryCut/,'Le feutre agit aussi sur la démo hors ligne');
assert.ok(!code.includes('requestMIDIAccess')&&!code.includes('getUserMedia'),'Démo isolée du MIDI et de l’USB');
console.log('Démo autonome : banque Ogg, feutre, zones, cache PWA et traitement complet : OK ('+bytes+' octets)');

