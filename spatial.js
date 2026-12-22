// Spatialisation de l'audio physique uniquement, sans séparation de notes exacte.
// Timbre and space profiles, also used for the offline hardware preview.
export function acousticProfile(id){
  return [
    {room:.55,seconds:1.6,bass:1,air:0,cutoff:6500},
    {room:.72,seconds:1.7,bass:3.5,air:-13,cutoff:2400},
    {room:1.15,seconds:3.4,bass:3,air:-1.5,cutoff:6200},
    {room:.78,seconds:2.1,bass:4,air:-6,cutoff:3900},
    {room:.85,seconds:2.5,bass:0,air:2,cutoff:8000},
    {room:.75,seconds:2.4,bass:2,air:-3,cutoff:4800},
    {room:.60,seconds:1.8,bass:2,air:-4.5,cutoff:3500},
    {room:1.05,seconds:3.1,bass:1,air:2,cutoff:7500}
  ][id]||{room:.55,seconds:1.6,bass:1,air:0,cutoff:6500};
}
export function adaptiveWet(amount,density,level=0,live=false){
  const a=Math.max(0,Math.min(1,Number(amount)||0));
  return a*(live?.26:1)/(1+Math.max(0,density)*.045+Math.max(0,level)*3);
}
export const BOUNDS=[65,131,262,523,1047];
export const AZIMUTHS={'180':[-80,-48,-16,16,48,80],'360':[-150,-90,-30,30,90,150]};
export function register(note){
  const hz=440*2**((note-69)/12);
  return BOUNDS.filter(f=>hz>=f).length;
}
export function position(deg){
  const a=deg*Math.PI/180;
  return {x:Math.sin(a),z:-Math.cos(a)};
}
export function hrtf(c,deg){
  const p=c.createPanner();p.panningModel='HRTF';
  if(p.panningModel!=='HRTF')throw Error('Binaural HRTF indisponible sur ce navigateur.');
  p.distanceModel='inverse';p.rolloffFactor=0;
  const {x,z}=position(deg);p.positionX.value=x;p.positionY.value=0;p.positionZ.value=z;
  return p;
}
// Deux réflexions mono indépendantes, jamais de retour direct du signal source.
export function wetSpace(c,verb,target,mode){
  if(mode==='natural'){verb.connect(target);return;}
  if(!AZIMUTHS[mode])throw Error('Orizon invalide.');
  const split=c.createChannelSplitter(2),angle=mode==='360'?135:65;
  const left=hrtf(c,-angle),right=hrtf(c,angle);
  const a=c.createGain(),b=c.createGain();a.gain.value=b.gain.value=.707;
  verb.connect(split);split.connect(left,0);split.connect(right,1);
  left.connect(a).connect(target);right.connect(b).connect(target);
}
// Envelope de guidage par registre, fenêtres de 250 ms, sans gating du piano.
export function guide(events,seconds,offset=0){
  const steps=Math.ceil(seconds*4)+1;
  const bins=Array.from({length:6},()=>new Float32Array(steps));
  for(const e of events){
    const d=e.d;if(!d||(d[0]&240)!==144||!d[2])continue;
    const i=Math.floor((e.t/1000+offset)*4);
    if(i<0||i>=steps)continue;
    const b=bins[register(d[1])];b[i]+=d[2]/127;
  }
  for(const b of bins){let prev=0;for(let i=0;i<steps;i++){
    prev=Math.max(Math.min(1,b[i]/2),prev*.82);
    b[i]=.76+.24*prev;
  }}
  return bins;
}
const filter=(c,type,frequency)=>{const f=c.createBiquadFilter();f.type=type;f.frequency.value=frequency;f.Q.value=.707;return f;};
// Render offline only. A conservative original stereo anchor preserves piano attacks.
export async function renderOrizon(buffer,events,mode,intensity,offset,impulse,preset='natural',morph=0,matter=null){
  if(!AZIMUTHS[mode])throw Error('Choisir Horizon 180° ou Sphère 360°.');
  if(!buffer?.length)throw Error('Capture audio du piano nécessaire.');
  const profile=acousticProfile(morph),sr=buffer.sampleRate,tail=profile.seconds+.2,duration=buffer.duration;
  const c=new OfflineAudioContext(2,buffer.length+Math.ceil(sr*tail),sr);
  const source=c.createBufferSource();source.buffer=buffer;
  const mix=c.createGain(),dry=c.createGain();const amount=Math.max(0,Math.min(1,Number(intensity)||0));
  dry.gain.value=1-.85*amount;source.connect(dry).connect(mix);
  const mono=c.createGain();mono.channelCount=1;mono.channelCountMode='explicit';mono.channelInterpretation='speakers';source.connect(mono);
  const envelopes=guide(events,duration,offset);
  for(let i=0;i<6;i++){
    let band=mono;
    if(i>0){const hp=filter(c,'highpass',BOUNDS[i-1]);band.connect(hp);band=hp;}
    if(i<5){const lp=filter(c,'lowpass',BOUNDS[i]);band.connect(lp);band=lp;}
    const g=c.createGain();const scale=1.22*amount;
    g.gain.value=scale*envelopes[i][0];
    for(let k=1;k<envelopes[i].length;k++)g.gain.setTargetAtTime(scale*envelopes[i][k],k*.25,.14);
    band.connect(g).connect(hrtf(c,AZIMUTHS[mode][i])).connect(mix);
  }
  const verb=c.createConvolver();verb.buffer=impulse(c,profile.seconds);
  const room=c.createGain();room.gain.value=profile.room*.72*amount;
  mono.connect(filter(c,'highpass',100)).connect(filter(c,'lowpass',profile.cutoff)).connect(verb);
  wetSpace(c,verb,room,mode);room.connect(mix);
  const hp=filter(c,'highpass',30),bass=filter(c,'lowshelf',180),eq=filter(c,'peaking',260),hi=filter(c,'highshelf',3500);bass.gain.value=profile.bass*amount;
  eq.gain.value=preset==='warm'?0:-1.5;hi.gain.value=(preset==='clear'?2:preset==='warm'?-1.5:.4)+profile.air*amount;
  const comp=c.createDynamicsCompressor();comp.threshold.value=-19;comp.knee.value=18;comp.ratio.value=1.8;comp.attack.value=.025;comp.release.value=.25;
  mix.connect(hp).connect(bass).connect(eq).connect(hi).connect(comp).connect(c.destination);
  if(matter)await matter(c,mix,events,morph,amount,offset);
  source.start();return c.startRendering();
}
