import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
const code=readFileSync(new URL('../matter.js',import.meta.url),'utf8');
const {SAMPLE_NAMES,noiseShape,matterGains,eventKind,releaseSample,PianoMatter,scheduleMatter}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));

assert.deepEqual(matterGains({matter:{attack:.5,release:.2,pedal:.1},texture:.3}),{attack:.5,release:.2,pedal:.1,texture:.3});
assert.deepEqual(matterGains({}),{attack:0,release:0,pedal:0,texture:0});
assert.equal(matterGains({matter:{attack:5}}).attack,1,'Gains bornés');
assert.equal(matterGains({matter:{attack:-2}}).attack,0);

assert.equal(eventKind([144,60,90]),'attack');
assert.equal(eventKind([144,60,0]),'release');
assert.equal(eventKind([128,60,64]),'release');
assert.equal(eventKind([176,64,127]),'down');
assert.equal(eventKind([176,64,0]),'up');
assert.equal(eventKind([176,66,127]),null,'La pédale centrale ne produit aucun bruit');
assert.equal(eventKind([145,60,100]),null,'Canal FX ignoré');
assert.equal(releaseSample(28),'rel28');
assert.equal(releaseSample(52),'rel52');
assert.equal(releaseSample(76),'rel76');

const noise=noiseShape(48000,1);
assert.equal(noise[0],0);
assert.ok(noise.some(x=>Math.abs(x)>.01));
assert.notDeepEqual(noise,noiseShape(48000,2));

let size=0;
for(const name of SAMPLE_NAMES){
  const f=new URL('../mechanics/'+name+'.ogg',import.meta.url);
  assert.equal(readFileSync(f).subarray(0,4).toString(),'OggS');
  size+=statSync(f).size;
}
assert.ok(size<100000,'Mécaniques légères');
assert.match(readFileSync(new URL('../mechanics/SOURCES.md',import.meta.url),'utf8'),/CC BY 3\.0/);

let started=0,stopped=0;
const node=()=>({connect(x){return x},gain:{value:0},pan:{value:0},playbackRate:{value:1},start(){started++},stop(){stopped++}});
const c={sampleRate:1000,createBuffer:(ch,n)=>({getChannelData:()=>new Float32Array(n)}),createBufferSource:node,createGain:node,createStereoPanner:node};
const params={matter:{attack:.5,release:.4,pedal:.3},texture:0};
const m=new PianoMatter(c,node(),params);
m.bank.set('rel52',{});
m.bank.set('pedalD1',{});
m.trigger([144,60,70],0,params);
m.trigger([128,60,0],.1,params);
m.trigger([176,64,127],.2,params);
m.trigger([176,64,127],.3,params);
assert.equal(started,3,'Attaque, relâchement, pédale sans doublon');
m.stop();
assert.equal(stopped,3);

const before=started;
m.grain(0,.1,60,.9);
assert.equal(started,before+1,'Grain procédural audible');
const tex={matter:{attack:.5,release:.4,pedal:.3},texture:1};
const m2=new PianoMatter(c,node(),tex);
m2.trigger([144,64,90],0,tex);
assert.ok(started>=before+3,'Le feutre fibreux ajoute une texture');
for(let i=0;i<40;i++)m2.grain(0,.1,60,(i%7)/7);
assert.ok(m2.voices.size<=24,'Pool de voix borné');

await scheduleMatter(c,node(),[],{matter:{attack:0,release:0,pedal:0},texture:0});
console.log('Matière : macros, attaques procédurales, relâches, pédales, grains bornés : OK ('+size+' octets)');
