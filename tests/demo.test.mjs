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
assert.match(sw,/pianobasique-o-v24/,"Cache PWA versionné");
assert.match(sw,/lutherie\.js/,"Lutherie mise en cache");
assert.match(code,/OfflineAudioContext/);
assert.match(code,/virtualMics/);
assert.match(code,/dryCut/,'Le feutre agit aussi sur la démo hors ligne');
assert.ok(!code.includes('requestMIDIAccess')&&!code.includes('getUserMedia'),'Démo isolée du MIDI et de l’USB');
console.log('Démo autonome : banque Ogg, feutre, zones, cache PWA et traitement complet : OK ('+bytes+' octets)');


// Simulate service-worker installation/activation with an old cache still present.
const {runInNewContext}=await import('node:vm');
const scope='https://example.test/Pianobasique/';
function simulateWorker(version){
  const handlers={},deleted=[],requests=[],messages=[];
  const old='pianobasique-o-v19',current=(sw.match(/CACHE='([^']+)'/)||[])[1];
  const currentCache={
    async addAll(items){requests.push(...items);},
    async match(key){
      if(key==='./index.html')return {text:async()=>version+' · Tout reste local'};
      return null;
    }
  };
  const ctx={
    self:{registration:{scope},addEventListener:(name,fn)=>handlers[name]=fn,
      skipWaiting:async()=>messages.push('skipWaiting'),clients:{claim:async()=>messages.push('claim')}},
    caches:{open:async name=>{assert.equal(name,current);return currentCache;},keys:async()=>[old,current,'other-app'],delete:async key=>deleted.push(key)},
    URL,Request,fetch:async()=>({network:true})
  };
  runInNewContext(sw,ctx);
  const event=async name=>{let done;handlers[name]({waitUntil:p=>{done=p;}});return done;};
  return {event,handlers,requests,messages,deleted};
}
const current=(sw.match(/CACHE='([^']+)'/)||[])[1];
const label=current.toUpperCase();
const fresh=simulateWorker(label);
await fresh.event('install');
assert.ok(fresh.requests.length>10&&fresh.requests.every(r=>r.cache==='reload'));
assert.deepEqual(fresh.messages,['skipWaiting']);
await fresh.event('activate');
assert.deepEqual(fresh.deleted,['pianobasique-o-v19']);
let response;
fresh.handlers.fetch({request:{url:scope+'?v=99',method:'GET',mode:'navigate'},respondWith:p=>{response=p;}});
assert.equal(await (await response).text(),label+' · Tout reste local');
fresh.handlers.fetch({request:{url:scope+'mechanics/SOURCES.md',method:'GET',mode:'navigate'},respondWith:p=>{response=p;}});
assert.equal((await response).network,true,'Non-app navigation is not replaced with the index');
const stale=simulateWorker('V19');
await assert.rejects(stale.event('install'),/Version HTML non concordante/);
assert.equal(stale.messages.length,0,'Never activate a stale HTML snapshot');
assert.match(html,/updateViaCache:'none'/);
console.log('PWA : préchargement frais, version vérifiée, activation, isolation des caches et navigation hors ligne : OK');
