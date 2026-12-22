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
// Crossfade the tail into the head; only imported recorded audio is used.
export function makeLoop(c,buffer){
  const n=buffer.length,fade=Math.min(Math.floor(n/4),Math.round(buffer.sampleRate*.05));
  if(fade<1)throw Error('Texture trop courte.');
  const out=c.createBuffer(Math.min(2,buffer.numberOfChannels),n-fade,buffer.sampleRate);
  let peak=0;
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const src=buffer.getChannelData(ch),dst=out.getChannelData(ch);
    for(let i=0;i<dst.length;i++){
      const x=i<fade?src[n-fade+i]*(1-i/fade)+src[i]*(i/fade):src[i];
      dst[i]=x;peak=Math.max(peak,Math.abs(x));
    }
  }
  const scale=peak>.0001?Math.min(3,.65/peak):1;
  for(let ch=0;ch<out.numberOfChannels;ch++){
    const a=out.getChannelData(ch);for(let i=0;i<a.length;i++)a[i]*=scale;
  }
  return out;
}
export function ambienceGain(level,density,rms=0){
  return .38*Math.max(0,Math.min(1,level||0))/(1+.075*Math.max(0,density)+3*Math.max(0,rms));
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
// Independent sparse vinyl patina: band-limited soft ticks, never triggered by a key.
export function vinylGrain(c){
  const n=Math.max(16,Math.floor(c.sampleRate*.024)),b=c.createBuffer(1,n,c.sampleRate),a=b.getChannelData(0);
  let seed=3819,prev=0;
  for(let i=0;i<n;i++){
    seed=(Math.imul(seed,1664525)+1013904223)|0;
    const x=seed/2147483648,env=Math.min(1,i/(n*.12))*Math.exp(-5*i/n)*Math.min(1,(n-i)/(n*.15));
    a[i]=(x-prev)*env*.34;prev=x;
  }
  return b;
}
export function vinylTick(c,buffer,target,time,level){
  const src=c.createBufferSource(),hp=c.createBiquadFilter(),lp=c.createBiquadFilter(),gain=c.createGain();
  src.buffer=buffer;hp.type='highpass';hp.frequency.value=1800;lp.type='lowpass';lp.frequency.value=5700;
  gain.gain.value=.028*Math.max(0,Math.min(1,level||0));
  src.connect(hp).connect(lp).connect(gain).connect(target);src.start(time);
}
export function vinylTimes(seconds){
  const out=[];let t=2.7,seed=8653;
  while(t<seconds){out.push(t);seed=(Math.imul(seed,1664525)+1013904223)|0;t+=3.5+4*((seed>>>0)/4294967296);}
  return out;
}
