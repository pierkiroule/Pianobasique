// Conventional stereo. No synthetic widening of a mono source, no phase delays.
const widthOf = p => Math.max(1, Math.min(1.25, p.width ?? 1));
export function virtualMics(c, params = {}) {
  const input = c.createGain(), output = c.createGain();
  input.channelCount = 2; input.channelCountMode = 'explicit';
  const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
  const a = c.createGain(), b = c.createGain(), d = c.createGain(), e = c.createGain();
  input.connect(split);
  split.connect(a,0); split.connect(b,1); split.connect(d,0); split.connect(e,1);
  a.connect(merge,0,0); b.connect(merge,0,0); d.connect(merge,0,1); e.connect(merge,0,1);
  merge.connect(output);
  function update(p) {
    const w=widthOf(p), direct=(1+w)/2, cross=(1-w)/2;
    for(const [node,value] of [[a,direct],[e,direct],[b,cross],[d,cross]]) {
      if(node.gain.setTargetAtTime)node.gain.setTargetAtTime(value,c.currentTime,.025);
      else node.gain.value=value;
    }
  }
  // Set initial values immediately (including in offline contexts).
  const w=widthOf(params);
  a.gain.value=e.gain.value=(1+w)/2; b.gain.value=d.gain.value=(1-w)/2;
  return {input,output,update};
}
export function wetSpace(c, verb, target, mode='natural') {
  if(mode!=='natural')throw Error('Mode stéréo invalide.');
  verb.connect(target);
}
export function adaptiveWet(amount,density,level=0,live=false) {
  return Math.max(0,Math.min(1,Number(amount)||0))*(live?1.15:1)/(1+Math.max(0,density)*.032+Math.max(0,level)*2);
}
export function fxLevels(p,density=0,level=0,live=false){
  const mix=Math.max(0,Math.min(1,Number(p.fxLevel??.75)||0));
  const intensity=Math.max(0,Math.min(1,Number(p.intensity)||0));
  const wet=intensity===0?0:Math.min(.85,adaptiveWet(p.wet,density,level,live)*mix*1.65);
  const delay=Math.min(.8,(Math.max(0,Math.min(1,Number(p.delayMix)||0)))*intensity*mix*.95/(1+density*.02+level*2));
  return {wet,delay};
}
export function stereoStats(buffer){
  const l=buffer.getChannelData(0),r=buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1));
  let ll=0,rr=0,lr=0,peak=0,clips=0;
  for(let i=0;i<l.length;i++){
    const a=l[i],b=r[i];ll+=a*a;rr+=b*b;lr+=a*b;
    const p=Math.max(Math.abs(a),Math.abs(b));peak=Math.max(peak,p);if(p>=.99)clips++;
  }
  const side=Math.sqrt(Math.max(0,ll+rr-2*lr)/Math.max(1e-12,ll+rr));
  const balance=10*Math.log10(Math.max(1e-12,ll)/Math.max(1e-12,rr));
  const correlation=lr/Math.max(1e-12,Math.sqrt(ll*rr));
  const state=peak<.0001?'silence':Math.abs(balance)>18?'déséquilibrée':buffer.numberOfChannels<2||side<.015?'mono':correlation<-.2?'phase suspecte':'stéréo';
  return {state,peak,clips,side,balance,correlation};
}
// A single normalized, seamless ambience bed for generated presets and imported recordings.
export function makeLoop(c,buffer,targetRms=.12){
  const n=buffer.length,fade=Math.min(Math.floor(n/4),Math.round(buffer.sampleRate*.25));
  if(fade<1)throw Error('Texture trop courte.');
  const out=c.createBuffer(Math.min(2,buffer.numberOfChannels),n-fade,buffer.sampleRate);
  let peak=0,energy=0;
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const src=buffer.getChannelData(ch),dst=out.getChannelData(ch);
    let mean=0;for(let i=0;i<src.length;i++)mean+=src[i];mean/=src.length;
    for(let i=0;i<dst.length;i++){
      const x=(i<fade?src[n-fade+i]*(1-i/fade)+src[i]*(i/fade):src[i])-mean;
      dst[i]=x;peak=Math.max(peak,Math.abs(x));energy+=x*x;
    }
  }
  const rms=Math.sqrt(energy/(out.numberOfChannels*out.length));
  if(peak<.0001||rms<.00002)throw Error('Fichier silencieux.');
  const scale=Math.min(8,.58/peak,targetRms/rms);
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const a=out.getChannelData(ch);for(let i=0;i<a.length;i++)a[i]*=scale;
  }
  return out;
}
// Generated beds, not field recordings. No impulses triggered by piano notes.
export function makeAmbiencePreset(c,kind){
  if(!['rain','vinyl'].includes(kind))throw Error('Ambiance inconnue.');
  const sr=24000,n=sr*24,b=c.createBuffer(2,n,sr);
  for(let ch=0;ch<2;ch++){
    let seed=10571+ch*8047,slow=0,mid=0,prev=0;
    const a=b.getChannelData(ch);
    const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return seed/2147483648;};
    for(let i=0;i<n;i++){
      const white=rand();slow=.992*slow+.008*white;mid=.77*mid+.23*white;
      const wash=mid-slow;
      const motion=.9+.1*Math.sin(2*Math.PI*i/(sr*(7.1+ch*.8)));
      a[i]=kind==='rain'?(wash*.50+(white-mid)*.045)*motion:wash*.16+(white-prev)*.015;
      prev=white;
    }
    // A few very soft, rounded vinyl specks; no hard mechanical clacks.
    if(kind==='vinyl'){
      for(let t=1.2+ch*.6;t<23;t+=2.5+Math.abs(rand())*3){
        const at=Math.floor(t*sr),len=Math.floor(.018*sr);
        for(let i=0;i<len&&at+i<n;i++){
          const env=Math.sin(Math.PI*i/len)**2;
          a[at+i]+=rand()*env*.13;
        }
      }
    }
  }
  return makeLoop(c,b,kind==='vinyl'?.065:.12);
}
export function ambienceGain(level,density,rms=0){
  const amount=Math.max(0,Math.min(1,Number(level)||0));
  // Limit ducking to -6 dB: dense playing must never erase the bed.
  const duck=Math.max(.5,1/(1+.07*Math.max(0,density)+3*Math.max(0,rms)));
  return .72*amount**1.15*duck;
}
// Same gain staging and gentle frequency shaping in all three render paths.
export function ambienceBus(c,target){
  const g=c.createGain(),hp=c.createBiquadFilter(),lp=c.createBiquadFilter();
  hp.type='highpass';hp.frequency.value=115;lp.type='lowpass';lp.frequency.value=6800;
  g.gain.value=0;g.connect(hp).connect(lp).connect(target);return g;
}
export function ambienceLoop(c,buffer,target,time=c.currentTime){
  const src=c.createBufferSource(),fade=c.createGain();
  src.buffer=buffer;src.loop=true;fade.gain.setValueAtTime(0,time);
  fade.gain.linearRampToValueAtTime(1,time+.12);
  src.connect(fade).connect(target);src.onended=()=>{src.disconnect();fade.disconnect();};src.start(time);
  return {stop(){
    const t=c.currentTime;try{fade.gain.cancelScheduledValues(t);fade.gain.setTargetAtTime(0,t,.025);src.stop(t+.12);}catch{}
  }};
}

// Finite, filtered echoes — no internal feedback loop. Zero signal before the first tap.
export function delayTaps(c,source,target,seconds){
  const input=c.createGain(),hp=c.createBiquadFilter(),lp=c.createBiquadFilter();
  hp.type='highpass';hp.frequency.value=180;lp.type='lowpass';lp.frequency.value=4200;
  source.connect(hp).connect(lp).connect(input);
  const taps=[];
  for(const [i,level] of [[1,.62],[2,.29],[3,.13]]){
    const d=c.createDelay(3),g=c.createGain();d.delayTime.value=seconds*i;g.gain.value=level;
    input.connect(d).connect(g).connect(target);taps.push(d);
  }
  return {update(value){for(let i=0;i<taps.length;i++)taps[i].delayTime.setTargetAtTime(value*(i+1),c.currentTime,.05);}};
}
