import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
const code=readFileSync(new URL('../matter.js',import.meta.url),'utf8');
const {SAMPLE_NAMES,matterGains,eventKind,releaseSample,PianoMatter,scheduleMatter}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
assert.deepEqual(matterGains({matter:{attack:1,release:.2,pedal:.1},texture:1}),{release:.12,pedal:.09});
assert.deepEqual(matterGains({}),{release:0,pedal:0});
assert.equal(eventKind([144,60,90]),'attack');
assert.equal(eventKind([144,60,0]),'release');
assert.equal(eventKind([128,60,64]),'release');
assert.equal(eventKind([176,64,127]),'down');
assert.equal(eventKind([176,64,0]),'up');
assert.equal(eventKind([176,66,127]),null);
assert.equal(eventKind([176,67,127]),null);
assert.equal(eventKind([145,60,100]),null);
assert.equal(releaseSample(28),'rel28');
assert.equal(releaseSample(52),'rel52');
assert.equal(releaseSample(76),'rel76');
assert.ok(!/noiseShape|createBuffer\(|grain\(/.test(code),'Aucune génération de bruit');
let size=0;
for(const name of SAMPLE_NAMES){
  const f=new URL('../mechanics/'+name+'.ogg',import.meta.url);
  assert.equal(readFileSync(f).subarray(0,4).toString(),'OggS');
  size+=statSync(f).size;
}
assert.ok(size<100000,'Mécaniques légères');
assert.match(readFileSync(new URL('../mechanics/SOURCES.md',import.meta.url),'utf8'),/CC BY 3\.0/);

let started=0,stopped=0,ramps=[];
const param=()=>({value:0,setValueAtTime(v,t){ramps.push([v,t]);},linearRampToValueAtTime(v,t){ramps.push([v,t]);},cancelScheduledValues(){}});
const node=()=>({connect(x){return x},gain:param(),pan:{value:0},start(){started++},stop(){stopped++}});
const c={sampleRate:1000,currentTime:0,createBufferSource:node,createGain:node,createStereoPanner:node,createBiquadFilter:()=>({...node(),frequency:{},Q:{}})};
const params={matter:{attack:1,release:.12,pedal:.09},texture:1};
const m=new PianoMatter(c,node(),params);
m.bank.set('rel52',{duration:.2});m.bank.set('pedalD1',{duration:.3});
m.trigger([144,60,70],0,params);assert.equal(started,0,'Aucun bruit sur note ON');
m.trigger([128,60,0],.1,params);assert.equal(started,1);
m.trigger([176,64,127],.2,params);m.trigger([176,64,127],.3,params);
assert.equal(started,2,'Pédale sans doublon');
assert.equal(ramps[0][0],0);assert.equal(ramps[3][0],0,'Fondu aux deux extrémités');
m.stop();assert.equal(stopped,2);
const b=new PianoMatter(c,node(),params);b.bank.set('rel52',{duration:.2});
const before=started;
for(let i=0;i<8;i++){b.trigger([144,50+i,80],.4);b.trigger([128,50+i,0],.5);}
assert.equal(started-before,3,'Accords : densité bornée');
const zero=new PianoMatter(c,node(),{matter:{},texture:1});zero.bank.set('rel52',{duration:.2});
zero.trigger([144,60,90],0);zero.trigger([128,60,0],.1);assert.equal(started-before,3,'Texture ancienne ignorée');
await scheduleMatter(c,node(),[],{matter:{}});
console.log('Mécaniques réelles : silence à l’attaque, enveloppes, densité et niveaux bornés : OK ('+size+' octets)');
