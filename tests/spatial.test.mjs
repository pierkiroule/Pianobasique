import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../spatial.js',import.meta.url),'utf8');
const s=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {register,position,guide,azimuths,virtualMics,wetSpace,adaptiveWet,BOUNDS}=s;

assert.equal(register(21),0);
assert.equal(register(108),5);
assert.deepEqual(BOUNDS,[65,131,262,523,1047]);
assert.ok(position(0).z<0&&position(150).z>0);

assert.deepEqual(azimuths('180',50).length,6);
assert.ok(azimuths('360',100)[0]<azimuths('360',0)[0],'Espace élargit la scène');
assert.ok(azimuths('360',100).every(a=>Math.abs(a)<=170),'Azimuts bornés');
assert.throws(()=>azimuths('nope',50),/invalide/);

const g=guide([{t:0,d:[144,21,127]},{t:1000,d:[144,108,127]},{t:10,d:[128,21,0]}],2);
assert.ok(g[0][0]>g[5][0],'Grave à gauche');
assert.ok(g[5][4]>g[1][4],'Aigu à droite');

const links=[],gains=[],delays=[];
const mk=()=>({gain:{value:0},delayTime:{value:0},panningModel:'HRTF',positionX:{},positionY:{},positionZ:{},
  connect(to,out){links.push([this,to,out]);return to;}});
const gainNode=()=>{const n=mk();gains.push(n);return n;};
const delayNode=()=>{const n=mk();delays.push(n);return n;};
const otherNode=()=>mk();
const ctx={createGain:gainNode,createChannelSplitter:otherNode,createChannelMerger:otherNode,createDelay:delayNode,createPanner:otherNode};
const mics=virtualMics(ctx,{width:1.4,spread:80});
assert.equal(gains[2].gain.value,.5,'Mid gauche');
assert.equal(gains[3].gain.value,.5,'Mid droite');
assert.equal(gains[4].gain.value,.5,'Side gauche');
assert.equal(gains[5].gain.value,-.5,'Side droite');
assert.equal(gains[7].gain.value,1.4,'Largeur appliquée');
assert.equal(gains[8].gain.value,1.4,'Largeur opposée');
assert.ok(Math.abs(delays[0].delayTime.value-.00092)<1e-9,'Délai Haas court');
assert.ok(links.some(l=>l[0]===mics.input),'Entrée des micros virtuels');
assert.ok(links.some(l=>l[1]===mics.output),'Sortie des micros virtuels');
mics.update({width:1.6,spread:100});
assert.equal(gains[7].gain.value,1.6);
assert.ok(delays[0].delayTime.value<.0015,'Délai toujours sous 1,5 ms');

const vlinks=[];
const vnode=function(){const n={gain:{value:0},panningModel:'HRTF',positionX:{},positionY:{},positionZ:{},connect(to,i){vlinks.push([n,to,i]);return to;}};return n;};
const vctx={createGain:vnode,createChannelSplitter:vnode,createPanner:vnode};
const verb=vnode(),target=vnode();
wetSpace(vctx,verb,target,'360');
assert.equal(vlinks.filter(l=>l[0]===verb).length,1,'Une seule sortie de réverbération');
assert.equal(vlinks.filter(l=>l[1]===target).length,2,'Deux réflexions indépendantes');
assert.ok(!vlinks.some(l=>l[0]===verb&&l[1]===target),'Aucun retour direct');
assert.throws(()=>wetSpace(vctx,verb,target,'invalid'),/invalide/);

assert.equal(adaptiveWet(0,0),0);
assert.equal(adaptiveWet(1,0,0,true),.26);
assert.ok(adaptiveWet(1,24,.1,true)<adaptiveWet(1,0,0,true));
assert.ok(adaptiveWet(1,0)>adaptiveWet(1,0,0,true));

assert.match(code,/virtualMics\(c, p\)/,'Micros virtuels dans le rendu');
assert.match(code,/wetSpace\(c, verb, mics\.input, space\)/);
assert.match(code,/source\.connect\(dry\)\.connect\(dryCut\)/,'Traitement intégral du direct hors ligne');
assert.match(code,/filter\(c, 'lowpass', p\.wetCut\)/,'Bande wet bornée');
assert.match(code,/hrtf\(c, azimuthList\[i\]\)/,'Répartition binaurale par registre');
assert.ok(!code.includes('source.connect(c.destination'),'Jamais de sortie directe');
console.log('Orizon : registres, azimuts, micros virtuels, wet-only et rendu intégral : OK');
